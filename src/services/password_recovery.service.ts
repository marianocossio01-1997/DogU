import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import axios from 'axios';
import prisma from '../database/prismaClient.js';
import { AppError } from '../utils/AppError.js';
import type { ForgotPasswordInput, ResetPasswordInput } from '../validators/password_recovery.validator.js';

interface ResetTokenPayload {
  email: string;
  codeHash: string;
  purpose: 'PASSWORD_RESET';
}
const getJwtSecret = (): string => {
  const secret = process.env.JWT_SECRET || process.env.SECRET_KEY;
  if (!secret) {
    throw new AppError('JWT_SECRET no está configurado en el servidor.', 500);
  }
  return secret;
};
const hashOtpCode = (email: string, code: string): string => {
  return crypto
    .createHmac('sha256', getJwtSecret())
    .update(`${email.toLowerCase().trim()}:${code.trim()}`)
    .digest('hex');
};
const sendRecoveryEmailViaBrevo = async ({
  toEmail,
  toName,
  otpCode,
}: {
  toEmail: string;
  toName: string;
  otpCode: string;
}) => {
  const apiKey = process.env.BREVO_API_KEY?.trim();
  const senderEmail = (process.env.SMTP_USER || 'newsbillosners1997@gmail.com').trim();
  if (!apiKey) {
    throw new AppError('Falta configurar BREVO_API_KEY en las variables de entorno de Railway.', 500);
  }
  try {
    await axios.post(
      'https://api.brevo.com/v3/smtp/email',
      {
        sender: { name: 'DogU Soporte', email: senderEmail },
        to: [{ email: toEmail, name: toName }],
        subject: 'Código de recuperación de contraseña - DogU',
        htmlContent: `
          <div style="font-family: Arial, sans-serif; max-width: 480px; margin: 0 auto; padding: 24px; border: 1px solid #e5e7eb; border-radius: 12px;">
            <h2 style="color: #111827; margin-bottom: 8px;">Recuperación de contraseña</h2>
            <p style="color: #4b5563; font-size: 15px;">Hola <strong>${toName}</strong>,</p>
            <p style="color: #4b5563; font-size: 15px;">Recibimos una solicitud para restablecer la contraseña de tu cuenta en <strong>DogU</strong>. Usá el siguiente código de verificación:</p>
            <div style="background-color: #f3f4f6; padding: 16px; border-radius: 8px; text-align: center; margin: 20px 0;">
              <span style="font-size: 32px; font-weight: bold; letter-spacing: 6px; color: #10b981;">${otpCode}</span>
            </div>
            <p style="color: #6b7280; font-size: 13px;">Este código vence en <strong>15 minutos</strong>. Si no solicitaste este cambio, ignorá este mensaje.</p>
          </div>
        `,
      },
      {
        headers: {
          'api-key': apiKey,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        timeout: 10000,
      }
    );
  } catch (error: any) {
    const detail = error?.response?.data?.message || error?.message || 'Error desconocido';
    console.error('🚨 Error enviando correo con Brevo:', detail);
    throw new AppError(`No se pudo enviar el correo: ${detail}`, 502);
  }
};
export const requestPasswordReset = async ({ email }: ForgotPasswordInput) => {
  const normalizedEmail = email.toLowerCase().trim();
  const user = await prisma.user.findUnique({
    where: { email: normalizedEmail },
    select: { id: true, fullname: true, email: true },
  });
  if (!user) {
    throw new AppError('No encontramos ninguna cuenta registrada con ese correo electrónico.', 404);
  }
  const otpCode = crypto.randomInt(100000, 999999).toString();
  const codeHash = hashOtpCode(normalizedEmail, otpCode);
  const resetToken = jwt.sign(
    {
      email: normalizedEmail,
      codeHash,
      purpose: 'PASSWORD_RESET',
    } satisfies ResetTokenPayload,
    getJwtSecret(),
    { expiresIn: '15m' }
  );
  await sendRecoveryEmailViaBrevo({
    toEmail: user.email,
    toName: user.fullname,
    otpCode,
  });
  return {
    message: 'Enviamos un código de 6 dígitos a tu correo electrónico.',
    resetToken,
  };
};
export const confirmPasswordReset = async ({
  email,
  code,
  resetToken,
  newPassword,
}: ResetPasswordInput) => {
  const normalizedEmail = email.toLowerCase().trim();
  let decoded: ResetTokenPayload;
  try {
    decoded = jwt.verify(resetToken, getJwtSecret()) as ResetTokenPayload;
  } catch {
    throw new AppError('El código de verificación venció o es inválido. Solicitá uno nuevo.', 400);
  }
  if (decoded.purpose !== 'PASSWORD_RESET' || decoded.email !== normalizedEmail) {
    throw new AppError('El token de recuperación no corresponde a este correo electrónico.', 400);
  }
  const incomingHash = hashOtpCode(normalizedEmail, code);
  if (incomingHash !== decoded.codeHash) {
    throw new AppError('El código de 6 dígitos ingresado es incorrecto.', 400);
  }
  const user = await prisma.user.findUnique({
    where: { email: normalizedEmail },
    select: { id: true },
  });
  if (!user) {
    throw new AppError('Usuario no encontrado.', 404);
  }
  const hashedPassword = await bcrypt.hash(newPassword, 10);
  await prisma.user.update({
    where: { id: user.id },
    data: { password: hashedPassword },
  });
  return {
    message: 'Contraseña actualizada correctamente. Ya podés iniciar sesión.',
  };
};