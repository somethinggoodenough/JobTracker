import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

/** Moved to /settings/runs. */
export default function Moved() { redirect("/settings/runs"); }
