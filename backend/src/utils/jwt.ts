import jwt from 'jsonwebtoken';

// JWT密钥（从环境变量获取）
const JWT_SECRET = process.env.JWT_SECRET || 'driver_location_secret_key';

// 生成token
export const generateToken = (riderId: string): string => {
  return jwt.sign({ riderId }, JWT_SECRET, { expiresIn: '24h' });
};

// 验证token
export const verifyToken = (token: string): { riderId: string } | null => {
  try {
    return jwt.verify(token, JWT_SECRET) as { riderId: string };
  } catch (error) {
    return null;
  }
};