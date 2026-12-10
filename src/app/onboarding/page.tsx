import { redirect } from "next/navigation";
import { COUNTRIES, countryCode } from "@/lib/constants";
import { currentUser } from "@/lib/auth";
import { getProfile, getSettings } from "@/lib/services/profile";
import { OnboardingForm } from "./form";

export const dynamic = "force-dynamic";
export const metadata = { title: "Set up · OpenSeeker" };

export default async function Onboarding({ searchParams }: { searchParams: Promise<{ again?: string }> }) {
  const u = await currentUser();
  if (u && !(await searchParams).again) redirect("/");
  const p = u ? await getProfile(u.id) : null;
  const s = u ? await getSettings(u.id) : null;
  return (
    <main className="mx-auto max-w-3xl px-4 py-8">
      <h1 className="text-xl font-semibold">Set up OpenSeeker</h1>
      <p className="mt-1 text-sm text-muted">About 5 minutes. Everything stays on this computer. You can change any of it later.</p>
      <OnboardingForm countries={COUNTRIES} initial={{
        firstName: p?.firstName ?? "", lastName: p?.lastName ?? "", email: p?.email ?? u?.email ?? "", phone: p?.phone ?? "", city: p?.city ?? "",
        postcode: p?.postcode ?? "", country: countryCode(p?.country) ?? "", linkedinUrl: p?.linkedinUrl ?? "", rightToWork: p?.rightToWork ?? "",
        noticePeriod: p?.noticePeriod ?? "", salaryExpectation: p?.salaryExpectation ?? "", dailyCap: s?.dailyCap ?? 10,
      }} />
    </main>
  );
}
