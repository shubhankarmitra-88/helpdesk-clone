import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { EmailApproval } from "@/features/approvals/components/email-approval";
import { readApprovalLink } from "@/features/approvals/server/links";
import { getDb } from "@/shared/server/db";

// The address holds a secret: do not pass it on to other sites, and do not list the page.
export const metadata: Metadata = { referrer: "no-referrer", robots: { index: false, follow: false } };

/** PUBLIC on purpose: opened from the approval email without sign-in. Opening it changes nothing. */
export default function EmailApprovalPage(props: PageProps<"/a/[token]">) {
  return (
    <main className="mx-auto max-w-[640px] px-5 py-10">
      <Suspense fallback={<div aria-busy="true" className="h-64 animate-pulse rounded-xl bg-secondary" />}>
        <Request params={props.params} />
      </Suspense>
    </main>
  );
}

async function Request({ params }: { params: PageProps<"/a/[token]">["params"] }) {
  await connection();
  const { token } = await params;
  const request = await readApprovalLink(getDb(), token);
  if (!request) {
    return (
      <div className="space-y-2 rounded-xl border bg-card p-5 text-sm">
        <p className="font-semibold">This link no longer works.</p>
        <p>It was used, it is older than 72 hours, or the request changed. <a className="underline" href="/approvals">Open your approvals</a> (sign-in needed).</p>
      </div>
    );
  }
  return <EmailApproval token={token} request={request} />;
}
