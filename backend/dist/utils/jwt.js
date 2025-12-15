"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.verifyToken = exports.generateToken = void 0;
const jsonwebtoken_1 = __importDefault(require("jsonwebtoken"));
// JWT密钥（从环境变量获取）
const JWT_SECRET = process.env.JWT_SECRET || 'driver_location_secret_key';
// 生成token
const generateToken = (riderId) => {
    return jsonwebtoken_1.default.sign({ riderId }, JWT_SECRET, { expiresIn: '168h' });
};
exports.generateToken = generateToken;
// 验证token
const verifyToken = (token) => {
    try {
        return jsonwebtoken_1.default.verify(token, JWT_SECRET);
    }
    catch (error) {
        return null;
    }
};
exports.verifyToken = verifyToken;
