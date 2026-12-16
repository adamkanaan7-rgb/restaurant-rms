import { getDict } from "@/lib/i18n";
import { PasswordForm } from "./password-form";

export default async function AccountPage() {
  const t = await getDict();
  return (
    <div className="max-w-md space-y-4">
      <h1 className="text-2xl font-semibold">{t.changePassword}</h1>
      <PasswordForm t={{
        newPassword: t.newPassword, repeatPassword: t.repeatPassword, save: t.save, saved: t.saved,
        passwordsDiffer: t.passwordsDiffer, passwordTooShort: t.passwordTooShort,
      }} />
    </div>
  );
}
