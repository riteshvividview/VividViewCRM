import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "Privacy policy | Vivid View CRM" };

// Public page: Google asks for it before people outside the company's Google Workspace can use "Continue with Google".
const SECTIONS: { title: string; text: string[] }[] = [
  {
    title: "Who this is for",
    text: ["Vivid View CRM is the internal work app of Vivid View. Only people added by the company can sign in. There is no public sign-up."],
  },
  {
    title: "What we get from Google",
    text: [
      "If you choose Continue with Google, we receive your name, email address and profile picture. We use them only to check that you have an account and to sign you in.",
      "We can't see your Gmail, Drive, Calendar, contacts or Google password. We never sell Google data, use it for advertising or use it to train AI.",
    ],
  },
  {
    title: "What the app stores",
    text: [
      "Your account details, and the work you do in the app, such as tasks, comments and files.",
      "For staff, also the records needed for employment, such as attendance, leave, salary, bank and ID details, and documents.",
    ],
  },
  {
    title: "Who can see it",
    text: [
      "People in the company, depending on their role. Salary, bank and ID details are open only to you and to the people who manage HR.",
      "The app runs on Supabase (database and sign-in), Vercel (hosting) and Cloudflare (files). They store or process data for us. We don't sell your data.",
    ],
  },
  {
    title: "Cookies",
    text: ["We use cookies to keep you signed in and to remember your settings. There are no advertising cookies. We measure how fast pages load so we can improve the app."],
  },
  {
    title: "How long we keep it",
    text: ["As long as you work with us, and afterwards for as long as the company needs the records for work, salary or legal reasons."],
  },
  {
    title: "Your choices",
    text: [
      "You can ask to see, correct or delete your data. Some records may have to be kept by law.",
      "You can remove the app's access to your Google account at any time at myaccount.google.com/connections.",
    ],
  },
];

export default function PrivacyPage() {
  return (
    <main className="min-h-[100dvh] bg-background px-4 py-12 text-foreground">
      <article className="mx-auto max-w-2xl">
        <p className="text-sm font-medium text-muted-foreground">Vivid View CRM</p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight">Privacy policy</h1>
        <p className="mt-1 text-sm text-muted-foreground">Last updated: 20 December 2026</p>
        {SECTIONS.map((s) => (
          <section key={s.title} className="mt-8">
            <h2 className="text-base font-semibold">{s.title}</h2>
            {s.text.map((t) => <p key={t} className="mt-2 text-sm leading-relaxed text-muted-foreground">{t}</p>)}
          </section>
        ))}
        <section className="mt-8">
          <h2 className="text-base font-semibold">Contact</h2>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
            Ask the person who manages your account, or write to{" "}
            <a href="mailto:contact@thevividview.in" className="font-medium text-purple-600 hover:text-purple-700">contact@thevividview.in</a>.
          </p>
        </section>
        <Link href="/auth/login" className="mt-10 inline-block text-sm font-medium text-purple-600 hover:text-purple-700">Back to sign in</Link>
      </article>
    </main>
  );
}
