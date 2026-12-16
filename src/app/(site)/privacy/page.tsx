import type { Metadata } from "next";
import Link from "next/link";
import { LegalPage, type LegalSection } from "@/components/site/legal-page";

export const metadata: Metadata = {
  title: "Privacy Policy",
  description: "How Polyshelf collects, uses, and protects personal data.",
};

const CONTACT = "tienngodev@gmail.com";

const sections: LegalSection[] = [
  {
    id: "who",
    title: "1. Who we are",
    body: (
      <p>
        Polyshelf is a free website for storing, searching, previewing, and
        downloading 3D models. An individual operates Polyshelf and is the
        controller of the personal data described here. In this policy,
        &quot;we&quot; means that operator. Contact:{" "}
        <a href={`mailto:${CONTACT}`}>{CONTACT}</a>.
      </p>
    ),
  },
  {
    id: "collect",
    title: "2. Data we collect",
    body: (
      <ul className="flex flex-col gap-2">
        <li>
          <strong>Account data from Google.</strong> When you sign in with
          Google, we receive your name, email address, and profile picture URL.
          We never receive your Google password.
        </li>
        <li>
          <strong>Session data.</strong> We store a session record with an
          expiry time and your browser user agent. We set one session cookie to
          keep you signed in.
        </li>
        <li>
          <strong>Content you add.</strong> Models, files, images, titles,
          descriptions, tags, prompts, notes, categories, model requests, and
          reports that you submit.
        </li>
        <li>
          <strong>Activity records.</strong> Download events, uploads, admin
          actions, and API key usage, linked to your account.
        </li>
        <li>
          <strong>API keys.</strong> We store only a hash and a short prefix of
          each key. We cannot show a key again after we create it.
        </li>
        <li>
          <strong>IP addresses.</strong> We do not store raw IP addresses. For
          rate limits, we keep a salted SHA-256 hash of the address.
        </li>
      </ul>
    ),
  },
  {
    id: "use",
    title: "3. How we use data",
    body: (
      <ul className="flex flex-col gap-2">
        <li>To sign you in and keep your account secure.</li>
        <li>To store, show, search, and deliver models.</li>
        <li>To limit abuse with rate limits and moderation.</li>
        <li>To answer your requests and reports.</li>
      </ul>
    ),
  },
  {
    id: "public",
    title: "4. What other people can see",
    body: (
      <p>
        Public and unlisted models show your display name with the model,
        together with its title, description, tags, prompt, notes, images, and
        files. Anyone with the link can see an unlisted model. Do not put
        personal or confidential data in these fields.
      </p>
    ),
  },
  {
    id: "processors",
    title: "5. Services that receive data",
    body: (
      <>
        <ul className="flex flex-col gap-2">
          <li>
            <strong>Google</strong> handles sign-in under the Google Privacy
            Policy.
          </li>
          <li>
            <strong>Voyage AI</strong> creates search embeddings when semantic
            search is on. It receives model titles, descriptions, tags, and
            prompts, and the text of search queries. It never receives notes,
            files, emails, or account data.
          </li>
          <li>
            <strong>Hosting.</strong> The site, database, and files run on a
            rented cloud server that we manage.
          </li>
        </ul>
        <p>
          These services can process data outside Vietnam. We do not sell
          personal data, and we do not use advertising or analytics trackers.
        </p>
      </>
    ),
  },
  {
    id: "retention",
    title: "6. How long we keep data",
    body: (
      <ul className="flex flex-col gap-2">
        <li>We keep account data while your account exists.</li>
        <li>
          When you delete a model, we hide it at once and remove its stored
          files 30 days later.
        </li>
        <li>Unfinished uploads are removed after 24 hours.</li>
        <li>
          Server backups can hold copies of data for a limited time after
          deletion.
        </li>
      </ul>
    ),
  },
  {
    id: "rights",
    title: "7. Your rights",
    body: (
      <p>
        Depending on the law that applies to you, you can ask to access,
        correct, or delete your personal data, to withdraw consent, or to object
        to or restrict processing. This includes rights under Vietnam&apos;s Law
        on Personal Data Protection No. 91/2025/QH15. Send requests to{" "}
        <a href={`mailto:${CONTACT}`}>{CONTACT}</a>. We can ask you to confirm
        that you own the account.
      </p>
    ),
  },
  {
    id: "security",
    title: "8. Security",
    body: (
      <p>
        We use HTTPS, hashed API keys, hashed IP addresses, short-lived download
        links, and access checks on every request. No system is perfectly
        secure. If a breach affects your data, we will tell you as the law
        requires.
      </p>
    ),
  },
  {
    id: "children",
    title: "9. Age limit",
    body: (
      <p>
        Polyshelf is not for people under 16. If you think a person under 16
        gave us personal data, contact us and we will delete it.
      </p>
    ),
  },
  {
    id: "changes",
    title: "10. Changes",
    body: (
      <p>
        We will post changes on this page and update the date above. Also read
        our <Link href="/terms">Terms of Service</Link>.
      </p>
    ),
  },
];

export default function PrivacyPage() {
  return (
    <LegalPage
      title="Privacy Policy"
      updated="December 17, 2026"
      intro={
        <p>
          This policy explains what personal data Polyshelf collects, why, and
          what choices you have.
        </p>
      }
      sections={sections}
    />
  );
}
