"use client";

import { Minus, Plus } from "lucide-react";
import { type ReactNode, useId } from "react";

import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { READING_PACES, type ReadingPace } from "../lib/readingPace";
import { partSizes } from "./TurnBar";

type RoomSettings = {
  focusBlur?: boolean;
  allowPartFullScreen?: boolean;
  showEveryonePartFullScreen?: boolean;
  readingPace?: ReadingPace;
};

/** How the room reads, as lines on the "Room" sheet. In screen share view the same settings are a menu. */
export function PartSettings({
  room,
  own,
}: {
  /** For hosts and moderators: what holds for everyone. */
  room: {
    isPdf: boolean;
    /** Pages for a PDF, words for an EPUB. */
    size: number;
    blur: boolean;
    allowFullScreen: boolean;
    everyoneFullScreen: boolean;
    pace: ReadingPace;
    disabled: boolean;
    onSize: (size: number) => void;
    onChange: (label: string, patch: RoomSettings) => void;
  } | null;
  /** What this person picks for themselves. */
  own: { isOn: boolean; isAllowed: boolean; onChange: (on: boolean) => void } | null;
}) {
  const paceId = useId();
  if (!room && !own) return null;
  return (
    <section>
      <h3>How you read</h3>
      {room ? (
        <>
          <PartLength {...room} />
          <Setting
            label="Blur the page outside the part"
            isOn={room.blur}
            disabled={room.disabled}
            onChange={(on) => room.onChange("blur", { focusBlur: on })}
          />
          <div className="py-3">
            <label htmlFor={paceId}>Time before Done reading works</label>
            <select
              id={paceId}
              value={room.pace}
              disabled={room.disabled}
              onChange={(event) => room.onChange("pace", { readingPace: event.target.value as ReadingPace })}
              className="mt-1.5 h-9 w-full rounded-md border border-input bg-background px-2 text-sm"
            >
              {READING_PACES.map((level) => (
                <option key={level.value} value={level.value}>
                  {level.wpm ? `${level.label}, ${level.wpm} words a minute` : `${level.label}, it works at once`}
                </option>
              ))}
            </select>
          </div>
          <Setting
            label="Allow the part full screen"
            isOn={room.allowFullScreen}
            disabled={room.disabled}
            onChange={(on) => room.onChange("allow-fullscreen", { allowPartFullScreen: on })}
          />
          <Setting
            label="Show everyone's part full screen"
            isOn={room.allowFullScreen && room.everyoneFullScreen}
            disabled={room.disabled || !room.allowFullScreen}
            onChange={(on) => room.onChange("everyone-fullscreen", { showEveryonePartFullScreen: on })}
          />
        </>
      ) : null}
      {own ? (
        <Setting
          label="Open my part full screen"
          hint={own.isAllowed ? "Only for you" : room ? "Off for this session" : "The host turned it off for this session"}
          isOn={own.isOn}
          disabled={!own.isAllowed}
          onChange={own.onChange}
        />
      ) : null}
    </section>
  );
}

function PartLength({ isPdf, size, disabled, onSize }: { isPdf: boolean; size: number; disabled: boolean; onSize: (size: number) => void }) {
  const { step, min, max, unit } = partSizes(isPdf);
  const change = (by: number) => onSize(Math.min(max, Math.max(min, size + by)));
  return (
    <Line label="Each part" hint={`${isPdf ? "" : "About "}${size} ${unit}${size === 1 ? "" : "s"}`}>
      <span className="flex gap-1">
        <Button type="button" size="icon-sm" variant="outline" aria-label="Shorter parts" disabled={disabled || size <= min} onClick={() => change(-step)}>
          <Minus aria-hidden="true" />
        </Button>
        <Button type="button" size="icon-sm" variant="outline" aria-label="Longer parts" disabled={disabled || size >= max} onClick={() => change(step)}>
          <Plus aria-hidden="true" />
        </Button>
      </span>
    </Line>
  );
}

function Setting({
  label,
  hint,
  isOn,
  disabled,
  onChange,
}: {
  label: string;
  hint?: string;
  isOn: boolean;
  disabled: boolean;
  onChange: (on: boolean) => void;
}) {
  const id = useId();
  return (
    <Line label={<label htmlFor={id}>{label}</label>} hint={hint}>
      <Switch id={id} checked={isOn} disabled={disabled} onCheckedChange={onChange} />
    </Line>
  );
}

function Line({ label, hint, children }: { label: ReactNode; hint?: string; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4 py-3">
      <span>
        {label}
        {hint ? <span className="block text-sm text-muted-foreground">{hint}</span> : null}
      </span>
      {children}
    </div>
  );
}
