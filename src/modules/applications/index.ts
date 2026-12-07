// Public API of @/modules/applications. Code outside this module imports only from here.
export { applicationAnalytics } from "./server/analytics";
export type { AnalyticsItem, AnalyticsOutcome, ApplicationAnalytics } from "./server/analytics";
export { applicationDetail, applicationError } from "./server/application-repository";
export { selectedApplicationResume } from "./server/resume-snapshot";
export { createApplication, deleteApplication, listApplications, updateApplication } from "./server/application-service";
