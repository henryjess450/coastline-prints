import { Img, Link, Section, Text } from "@react-email/components";
import type { Copy } from "@/lib/email/copy/types";
import type { plateBlockedEmail, printApprovalEmail } from "@/lib/email/copy/defs/printers";
import { colors, EmailLayout, H1, Label, Paras, PillButton } from "./components/Layout";

export type PrintApprovalData = {
  needsFile: boolean;
  tomorrow: boolean;
  /** One button per loaded AMS slot (single-colour prints). Empty when the printer is offline. */
  slots: { label: string; name: string; color: string; href: string; suggested: boolean }[];
  /** Multicolour, or the AMS wasn't readable: one button to the page. */
  chooseHref: string | null;
  declineHref: string;
  adminHref: string;
};

/** "Print this?" to the owner: a button per AMS spool, and Don't print. */
export function PrintApproval({ d, copy }: { d: PrintApprovalData; copy: Copy<typeof printApprovalEmail> }) {
  if (d.needsFile) {
    return (
      <EmailLayout preview={copy.subjectNeedsFile} footerNote="On-demand printing. Only sent to you.">
        <H1>{copy.needsFileHeading}</H1>
        <Paras muted text={copy.needsFile} />
        <Section style={{ marginTop: 8 }}>
          <PillButton href={d.adminHref}>{copy.needsFileButton}</PillButton>
        </Section>
      </EmailLayout>
    );
  }
  return (
    <EmailLayout preview={copy.subject} footerNote="On-demand printing. Only sent to you.">
      <H1>{copy.heading}</H1>
      <Paras muted text={d.tomorrow ? copy.introTomorrow : copy.intro} />
      <Label>{copy.pickLabel}</Label>
      {d.slots.length > 0 ? (
        <>
          {d.slots.map((s, i) => (
            <Section key={i} style={{ margin: "0 0 8px" }}>
              <Link
                href={s.href}
                style={{ display: "block", border: `2px solid ${s.suggested ? colors.brand : colors.line}`, borderRadius: 14, padding: "12px 14px", textDecoration: "none", color: colors.text }}
              >
                <span style={{ display: "inline-block", width: 18, height: 18, borderRadius: 999, backgroundColor: s.color, border: `1px solid ${colors.line}`, verticalAlign: "middle", marginRight: 10 }} />
                <span style={{ fontSize: 15, fontWeight: 600, verticalAlign: "middle" }}>{s.label}</span>
                <span style={{ fontSize: 14, color: colors.muted, verticalAlign: "middle" }}> · {s.name}</span>
                {s.suggested && <span style={{ fontSize: 12, fontWeight: 700, color: colors.brand, verticalAlign: "middle" }}> · closest match</span>}
              </Link>
            </Section>
          ))}
          <Text style={{ margin: "4px 0 14px", fontSize: 13, color: colors.faint }}>{copy.pickHint}</Text>
        </>
      ) : (
        <Paras muted text={copy.noAms} />
      )}
      {d.chooseHref && (
        <Section style={{ margin: "4px 0 12px" }}>
          <PillButton href={d.chooseHref}>{copy.chooseButton}</PillButton>
        </Section>
      )}
      <Text style={{ margin: "10px 0 0", fontSize: 14 }}>
        <Link href={d.declineHref} style={{ color: colors.muted, textDecoration: "underline" }}>
          {copy.declineButton}
        </Link>
      </Text>
    </EmailLayout>
  );
}

/** The camera saw something on the build plate, so an approved print is waiting. */
export function PlateBlocked({ adminHref, copy }: { adminHref: string; copy: Copy<typeof plateBlockedEmail> }) {
  return (
    <EmailLayout preview={copy.subject} footerNote="On-demand printing. Only sent to you.">
      <H1>{copy.heading}</H1>
      <Paras muted text={copy.body} />
      <Section style={{ marginTop: 8 }}>
        <PillButton href={adminHref}>{copy.button}</PillButton>
      </Section>
    </EmailLayout>
  );
}

/** A print failed, errored, stalled or the printer went quiet. */
export function PrintProblem({ adminHref, heading, body, subject, button, footerNote = "On-demand printing. Only sent to you.", photo }: { /** Describes the attached photo (cid "finished"), if there is one. */ photo?: string; adminHref: string; heading: string; body: string; subject: string; button: string; footerNote?: string }) {
  return (
    <EmailLayout preview={subject} footerNote={footerNote}>
      <H1>{heading}</H1>
      <Paras muted text={body} />
      {photo && <Img src="cid:finished" alt={photo} width={525} style={{ display: "block", width: "100%", maxWidth: 525, height: "auto", borderRadius: 16, margin: "8px 0 14px" }} />}
      <Section style={{ marginTop: 8 }}>
        <PillButton href={adminHref}>{button}</PillButton>
      </Section>
    </EmailLayout>
  );
}
