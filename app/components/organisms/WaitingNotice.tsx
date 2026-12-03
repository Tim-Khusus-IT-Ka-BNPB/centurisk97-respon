import { Form } from "react-router";
import { useBusy } from "../../lib/hooks";
import { useText } from "../../lib/text";
import { Button } from "../atoms/Button";
import { Icon } from "../atoms/Icon";

// A report an officer looks at before it is in their list, on its sender's own page: what it waits for, and
// that a photo of the place helps. It asks nothing: the sender's own word would prove nothing.
export function WaitingNotice({ mayAdd }: { readonly mayAdd: boolean }) {
  const t = useText();
  const adding = useBusy("followUp", "action");
  return (
    <section
      aria-labelledby="own-waiting"
      className="flex flex-col gap-4 rounded-card border-2 border-warn-icon bg-surface p-4 shadow-card md:p-5"
    >
      <div className="flex flex-col gap-2">
        <h2 id="own-waiting" className="flex items-start gap-2 text-card font-bold">
          <Icon name="circleHelp" className="mt-0.5 size-5 shrink-0 text-warn-icon" />
          {t("tracking.waiting.title")}
        </h2>
        <p>{t("ownReport.waiting.why")}</p>
      </div>
      {mayAdd ? (
        <Form method="post" className="flex flex-col items-start gap-2">
          <p className="text-meta text-muted">{t("ownReport.waiting.add")}</p>
          <Button name="action" value="followUp" busyLabel={adding ? t("followUp.busy") : null}>
            <Icon name="camera" className="size-5" />
            {t("ownReport.waiting.addButton")}
          </Button>
        </Form>
      ) : null}
      <p className="text-meta">{t("ownReport.waiting.danger")}</p>
    </section>
  );
}
