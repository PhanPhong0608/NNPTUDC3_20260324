let userModel = require("../schemas/users");
let bcrypt = require('bcrypt')
let jwt = require('jsonwebtoken')
let fs = require('fs')

module.exports = {
    CreateAnUser: async function (username, password, email, role, session, fullName, avatarUrl, status, loginCount) {
        let newItem = new userModel({
            username: username,
            password: password,
            email: email,
            fullName: fullName,
            avatarUrl: avatarUrl,
            status: status,
            role: role,
            loginCount: loginCount
        });
        await newItem.save({ session });
        return newItem;
    },
    GetAllUser: async function () {
        return await userModel
            .find({ isDeleted: false })
    },
    GetUserById: async function (id) {
        try {
            return await userModel
                .findOne({
                    isDeleted: false,
                    _id: id
                }).populate('role')
        } catch (error) {
            return false;
        }
    },
    GetUserByEmail: async function (email) {
        try {
            return await userModel
                .findOne({
                    isDeleted: false,
                    email: email
                })
        } catch (error) {
            return false;
        }
    },
    GetUserByToken: async function (token) {
        try {
            let user = await userModel
                .findOne({
                    isDeleted: false,
                    forgotPasswordToken: token
                })
            if (user.forgotPasswordTokenExp > Date.now()) {
                return user;
            }
            return false;
        } catch (error) {
            return false;
        }
    },
    QueryLogin: async function (username, password) {
        if (!username || !password) {
            return false;
        }
        let user = await userModel.findOne({
            username: username,
            isDeleted: false
        })
        if (user) {
            if (user.lockTime && user.lockTime > Date.now()) {
                return false;
            } else {
                if (bcrypt.compareSync(password, user.password)) {
                    user.loginCount = 0;
                    await user.save();
                    let token = jwt.sign({
                        id: user.id
                    }, 'secret', {
                        expiresIn: '1d'
                    })
                    return token;
                } else {
                    //sai pass
                    user.loginCount++;
                    if (user.loginCount == 3) {
                        user.loginCount = 0;
                        user.lockTime = Date.now() + 3_600_000;
                    }
                    await user.save();
                    return false;
                }
            }
        } else {
            return false;
        }
    },
    ChangePassword: async function (user, oldPassword, newPassword) {
        if (bcrypt.compareSync(oldPassword, user.password)) {
            user.password = newPassword;
            await user.save();
            return true;
        } else {
            return false;
        }
    },
    ImportUsers: async function (fileData) {
        let exceljs = require('exceljs');
        let workbook = new exceljs.Workbook();
        await workbook.xlsx.readFile(fileData.path);
        let worksheet = workbook.getWorksheet(1);
        
        let roleModel = require('../schemas/roles');
        // Let's assume the user role is conventionally named 'USER' or 'user'
        let userRole = await roleModel.findOne({ name: { $regex: /^user$/i } });
        if (!userRole) {
            userRole = new roleModel({
                name: "USER",
                description: "Default user role"
            });
            await userRole.save();
        }

        let crypto = require('crypto');
        let { sendPasswordMail } = require('../utils/sendMail');
        
        let importedUsers = [];
        const rows = [];
        worksheet.eachRow((row, rowNumber) => {
            if(rowNumber > 1) rows.push(row);
        });

        for (let row of rows) {
            let username = row.getCell(1).value;
            let email = row.getCell(2).value;
            
            username = username && username.text ? username.text : username;
            email = email && email.text ? email.text : email;
            
            // Check formula result if any
            if(username && username.result) username = username.result;
            if(email && email.result) email = email.result;

            if (username && email) {
                // Generate 16 character password
                let password = crypto.randomBytes(8).toString('hex'); 
                try {
                    // Check if already exist
                    let existingUser = await userModel.findOne({ $or: [{ username: username }, { email: email }] });
                    if (!existingUser) {
                        let newItem = new userModel({
                            username: username,
                            password: password,
                            email: email,
                            role: userRole._id
                        });
                        await newItem.save();
                        importedUsers.push(username);
                        await sendPasswordMail(email, username, password);
                    } else {
                        console.log("User already exists:", username, email);
                    }
                } catch (err) {
                    console.log("Error importing user:", username, err.message);
                }
            }
        }
        
        // Clean up file
        try {
            fs.unlinkSync(fileData.path);
        } catch (e) {
            console.log("Cannot delete temp file", e);
        }

        return importedUsers;
    }
}