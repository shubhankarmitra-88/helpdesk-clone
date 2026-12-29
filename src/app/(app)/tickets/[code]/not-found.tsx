import Link from "next/link";

export default function TicketNotFound() {
  return (
    <div className="mx-auto max-w-[870px] rounded-xl border bg-card p-6 text-sm">
      <h1 className="text-lg font-bold">Request not found</h1>
      <p className="mt-1">There is no request with this number, or you cannot see it.</p>
      <Link href="/" className="mt-3 inline-block text-primary underline">Back to my requests</Link>
    </div>
  );
}
