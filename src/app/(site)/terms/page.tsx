import type { Metadata } from "next";
import Link from "next/link";
import { LegalPage, type LegalSection } from "@/components/site/legal-page";

export const metadata: Metadata = {
  title: "Terms of Service",
  description: "The rules for using Polyshelf.",
};

const CONTACT = "tienngodev@gmail.com";

const sections: LegalSection[] = [
  {
    id: "accept",
    title: "1. Agreement",
    body: (
      <p>
        These terms apply to the Polyshelf website, REST API, and MCP server. An
        individual operates Polyshelf. In these terms, &quot;we&quot; means that
        operator. If you use Polyshelf, you accept these terms and our{" "}
        <Link href="/privacy">Privacy Policy</Link>. If you do not accept them,
        do not use Polyshelf.
      </p>
    ),
  },
  {
    id: "eligibility",
    title: "2. Who can use Polyshelf",
    body: (
      <p>
        You must be at least 16 years old. You sign in with a Google account and
        you are responsible for activity on your account.
      </p>
    ),
  },
  {
    id: "content",
    title: "3. Your content and licenses",
    body: (
      <>
        <p>
          You keep ownership of the models and other content that you upload.
          For each model, you choose a license: CC0, CC BY 4.0, CC BY-NC 4.0, or
          All rights reserved. Other people can use your model under the license
          that you chose.
        </p>
        <p>
          You give us a worldwide, free, non-exclusive license to store, copy,
          process, display, and deliver your content, only to operate Polyshelf.
          This license ends when we remove the content, except for copies in
          backups for a limited time.
        </p>
        <p>
          You confirm that you have the rights to upload the content and to
          grant the license that you choose.
        </p>
      </>
    ),
  },
  {
    id: "downloads",
    title: "4. Using models from other people",
    body: (
      <p>
        Each model shows its license. You must follow that license. We do not
        check that an uploader owns the rights to a model, and we give no
        guarantee about any model.
      </p>
    ),
  },
  {
    id: "rules",
    title: "5. Rules",
    body: (
      <>
        <p>Do not upload or use Polyshelf for:</p>
        <ul className="flex flex-col gap-2">
          <li>
            content that infringes copyright, trademarks, or other rights;
          </li>
          <li>illegal, sexual, violent, or hateful content;</li>
          <li>malware or files that try to harm users or systems;</li>
          <li>personal data of other people without permission;</li>
          <li>
            attempts to get around rate limits, access checks, or security;
          </li>
          <li>automated traffic that puts too much load on the service.</li>
        </ul>
      </>
    ),
  },
  {
    id: "api",
    title: "6. API keys and agents",
    body: (
      <p>
        Keep your API keys secret. You are responsible for every action taken
        with your keys, including actions by AI agents that use them. Revoke a
        key on your dashboard if you think someone else has it.
      </p>
    ),
  },
  {
    id: "moderation",
    title: "7. Reports and moderation",
    body: (
      <p>
        Anyone signed in can report a model. We can hide or delete content and
        suspend accounts that break these terms or the law. To report
        infringement, use the Report button or email{" "}
        <a href={`mailto:${CONTACT}`}>{CONTACT}</a> with a link to the model and
        proof of your rights.
      </p>
    ),
  },
  {
    id: "service",
    title: "8. The service",
    body: (
      <p>
        Polyshelf is free. We can change, limit, or stop any part of it at any
        time. We set storage and upload limits, and we can change them.
      </p>
    ),
  },
  {
    id: "warranty",
    title: "9. No warranty",
    body: (
      <p>
        We provide Polyshelf &quot;as is&quot; and &quot;as available&quot;,
        without warranties of any kind, to the extent the law allows. We do not
        promise that the service will be available, error-free, or that data
        will never be lost. Keep your own copies of your files.
      </p>
    ),
  },
  {
    id: "liability",
    title: "10. Limit of liability",
    body: (
      <p>
        To the extent the law allows, we are not liable for indirect or
        consequential loss, lost data, or lost profits that come from your use
        of Polyshelf or of content from other users.
      </p>
    ),
  },
  {
    id: "end",
    title: "11. Ending your use",
    body: (
      <p>
        You can stop using Polyshelf at any time. To delete your account, email{" "}
        <a href={`mailto:${CONTACT}`}>{CONTACT}</a>. We can suspend or end your
        access if you break these terms.
      </p>
    ),
  },
  {
    id: "law",
    title: "12. Governing law",
    body: (
      <p>
        The laws of Vietnam govern these terms. Courts in Vietnam have
        jurisdiction over disputes, unless a law that protects you says
        otherwise.
      </p>
    ),
  },
  {
    id: "changes",
    title: "13. Changes",
    body: (
      <p>
        We can change these terms. We will post the new version on this page and
        update the date above. If you keep using Polyshelf after a change, you
        accept the new terms.
      </p>
    ),
  },
];

export default function TermsPage() {
  return (
    <LegalPage
      title="Terms of Service"
      updated="December 17, 2026"
      intro={<p>Please read these terms before you use Polyshelf.</p>}
      sections={sections}
    />
  );
}
