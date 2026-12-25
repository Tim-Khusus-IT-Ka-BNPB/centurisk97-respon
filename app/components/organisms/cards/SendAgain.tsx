import { Button, Icon } from "@centurisk97/platform/kit";
import { useNavigation, useSubmit } from "react-router";
import { useText } from "../../../lib/text";

// An answer that did not go: sent again as it was, its photo with it, under the same turn key, so it is recorded once.
export function SendAgain({ unsent }: { readonly unsent: FormData }) {
  const t = useText();
  const submit = useSubmit();
  const sending = useNavigation().formMethod === "POST";
  return (
    <Button
      type="button"
      className="self-start"
      busyLabel={sending ? t("common.saving") : null}
      onClick={() =>
        submit(unsent, { method: "post", encType: "multipart/form-data", replace: true, preventScrollReset: true })
      }
    >
      <Icon name="rotateCw" />
      {t("draft.retry")}
    </Button>
  );
}
