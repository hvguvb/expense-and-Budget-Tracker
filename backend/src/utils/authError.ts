export class AuthError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
export const unauthorized = () =>
  new AuthError(401, "يرجى تسجيل الدخول مجدداً.");
export const invalidLink = () =>
  new AuthError(400, "الرابط غير صالح أو منتهي الصلاحية.");
