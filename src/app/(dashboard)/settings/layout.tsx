import type { ReactNode } from "react";
import { SettingsTabs } from "./settings-tabs";

export default function SettingsLayout({ children }: { children: ReactNode }) {
  return <section>
    <SettingsTabs />
    <div className="mt-6">{children}</div>
  </section>;
}
