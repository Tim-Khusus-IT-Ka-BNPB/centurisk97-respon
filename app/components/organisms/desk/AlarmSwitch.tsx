import { Icon } from "@centurisk97/platform/kit";
import { useEffect, useSyncExternalStore } from "react";
import {
  type AlarmState,
  alarmState,
  askForAlarm,
  notificationsBlocked,
  onAlarmChange,
  wakeOnGesture,
} from "../../../lib/alarm";
import { useText } from "../../../lib/text";

// Before the page runs script there is nothing to turn on.
const unknown = (): AlarmState => "none";

// The emergency alarm, turned on from the menu before any emergency comes. After a reload the
// notifications still come; the sound waits for one click, on this button or anywhere on the page.
export function AlarmSwitch() {
  const t = useText();
  const state = useSyncExternalStore(onAlarmChange, alarmState, unknown);
  useEffect(() => wakeOnGesture(), []);
  if (state === "none") return null;
  if (state === "on")
    return (
      <p role="status" className="flex items-start gap-3 px-3 py-1.5 text-meta">
        <Icon name="bell" className="text-primary" />
        <span className="flex flex-col gap-0.5">
          <span className="font-semibold">{t("desk.alarm.on")}</span>
          {notificationsBlocked() ? <span className="text-muted">{t("desk.alarm.blocked")}</span> : null}
        </span>
      </p>
    );
  const hint = t(state === "off" ? "desk.alarm.turnOnHint" : "desk.alarm.wakeHint");
  return (
    <button
      type="button"
      title={hint}
      className="flex min-h-target-min w-full items-center gap-3 rounded-control bg-warn-tint px-3 text-start text-meta font-semibold text-ink pointer-fine:min-h-10"
      onClick={() => void askForAlarm()}
    >
      <Icon name="bellOff" className="text-warn-icon" />
      {t(state === "off" ? "desk.alarm.turnOn" : "desk.alarm.wake")}
      <span className="sr-only">. {hint}</span>
    </button>
  );
}
