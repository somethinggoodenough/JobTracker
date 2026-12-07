import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

/** Moved to /settings/sources. */
export default function Moved() { redirect("/settings/sources"); }
