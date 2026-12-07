// The UI dictionary: shared strings plus one file per module. Adding a module with UI text
// means adding its messages here; duplicate keys throw at startup.
import { mergeMessages } from "@/shared/i18n/translate";
import { messages as shared } from "@/shared/i18n/messages";
import { messages as applications } from "@/modules/applications/ui/messages";
import { messages as jobs } from "@/modules/jobs/ui/messages";
import { messages as resumes } from "@/modules/resumes/ui/messages";
import { messages as screening } from "@/modules/screening/ui/messages";
import { messages as sources } from "@/modules/sources/ui/messages";
import { messages as sync } from "@/modules/sync/ui/messages";

export const messages = mergeMessages(shared, applications, jobs, resumes, screening, sources, sync);
