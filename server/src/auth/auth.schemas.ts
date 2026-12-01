import { z } from "zod";

// NFC like the rate limiter (auth-rate-limit.ts), so one address never has two spellings or buckets.
const email = z.string().trim().normalize("NFC").toLowerCase().pipe(z.email().max(254));
const password = z.string().min(10).max(128);

export const registerSchema = z
  .object({
    email,
    password,
    name: z.string().trim().min(2).max(80),
  })
  .strict();

export const loginSchema = z
  .object({
    email,
    password: z.string().min(1).max(128),
  })
  .strict();

/** New password follows the registration rule (10–128) and must differ from the current one. */
export const changePasswordSchema = z
  .object({ currentPassword: z.string().min(1).max(128), newPassword: password })
  .strict()
  .refine((value) => value.currentPassword !== value.newPassword, {
    path: ["newPassword"],
    message: "The new password must differ from the current one",
  });

export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;
export type RegisterInput = z.infer<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
