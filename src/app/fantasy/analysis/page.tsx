import { permanentRedirect } from "next/navigation";

export default function LegacyFantasyPage() { permanentRedirect("/fantasy?view=analysis"); }
