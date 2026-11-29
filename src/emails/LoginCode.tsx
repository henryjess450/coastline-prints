import { Section, Text } from "@react-email/components";
import type { Copy } from "@/lib/email/copy/types";
import type { loginCodeEmail } from "@/lib/email/copy/defs/customers";
import { colors, EmailLayout, H1, Paras } from "./components/Layout";

/** The 6-digit sign-in code, or (`change`) the code that confirms a new email for an account. */
export function LoginCode({ code, change, copy }: { code: string; change?: boolean; copy: Copy<typeof loginCodeEmail> }) {
  return (
    <EmailLayout preview={change ? copy.previewChange : copy.preview} footerNote={change ? copy.footerChange : copy.footer}>
      <H1>{change ? copy.headingChange : copy.heading}</H1>
      <Paras muted text={change ? copy.introChange : copy.intro} />
      <Section style={{ backgroundColor: colors.brandSoft, borderRadius: 12, padding: "18px 20px", margin: "6px 0 14px", textAlign: "center" }}>
        <Text style={{ margin: 0, fontSize: 34, fontWeight: 700, letterSpacing: "0.3em", color: colors.brand, fontFamily: "'SFMono-Regular', Menlo, Consolas, monospace" }}>{code}</Text>
      </Section>
      <Paras muted text={copy.expiry} />
    </EmailLayout>
  );
}
