import { Badge } from "@/components/ui/badge";
import { requireUser } from "@/server/auth/current-user";

export default async function Home() {
  // Every page checks the user itself. The layout is not a guard: Next.js renders layout and page separately.
  const user = await requireUser();
  return (
    <>
      <h1 className="text-[25px] font-bold">Good morning, {user.name.split(" ")[0]}</h1>
      <p className="mt-1 text-sm text-muted-foreground">Here&apos;s everything you&apos;ve raised — select any request to view its status.</p>
      <div className="mt-6 rounded-lg border bg-card p-4">
        <span className="label-mono text-orange-deep">TN-000028</span>{" "}
        <Badge tone="red">High</Badge> <Badge tone="yellow">Pending Assignment</Badge>
      </div>
      <p className="mt-6 text-sm">
        Token preview: <a className="text-primary underline" href="/design">/design</a>
      </p>
    </>
  );
}
