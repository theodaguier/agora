import { AgentAvatar } from "@/components/AgentAvatar";
import { AGENT_SHAPES } from "@agora/core";
import { agentAccent, avatarColors, type AvatarShape } from "@/lib/agent-avatar";
import { SettingsItem } from "@/components/settings/parts";
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useState } from "react";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { cn } from "@/lib/utils";
import { defineMessages, useT } from "@/i18n";

export const shapeMessages = defineMessages<{ shapes: Record<AvatarShape, string>; shape: string; color: string }>({
  en: {
    shapes: { bean: "Bean", pill: "Pill", triangle: "Triangle", shield: "Shield", circle: "Circle", cloud: "Cloud", drop: "Drop" },
    shape: "Shape",
    color: "Color",
  },
  fr: {
    shapes: { bean: "Haricot", pill: "Gélule", triangle: "Triangle", shield: "Écusson", circle: "Cercle", cloud: "Nuage", drop: "Goutte" },
    shape: "Forme",
    color: "Couleur",
  },
});

/** An agent's figure: its colour, then its shape (Figma « formes des agents »), each choice drawn in the other. */
export function AvatarPicker(props: {
  shape: AvatarShape;
  color: string;
  onShapeChange: (shape: AvatarShape) => void;
  onColorChange: (color: string) => void;
  /** Centered under a large preview (setup wizard). */
  centered?: boolean;
  className?: string;
}) {
  const t = useT(shapeMessages);
  // Single value at a time: ignore deselecting the active item.
  const pick = <T,>(values: T[], apply: (v: T) => void) => values[0] !== undefined && apply(values[0]);

  return (
    <FieldGroup className={cn("gap-4", props.className)}>
      <Field>
        <FieldLabel className={cn("font-normal text-muted-foreground", props.centered && "justify-center")}>{t.color}</FieldLabel>
        <ToggleGroup aria-label={t.color} value={[agentAccent(props.color)]} onValueChange={(v) => pick(v as string[], props.onColorChange)} spacing={2} className={cn(props.centered && "justify-center")}>
          {avatarColors.map((c) => (
            <ToggleGroupItem
              key={c}
              value={c}
              aria-label={c}
              className="size-10 min-w-10 rounded-full p-0 ring-offset-2 ring-offset-background aria-pressed:ring-2 aria-pressed:ring-foreground"
            >
              <AgentAvatar agent={{ avatar: { color: c, shape: "circle" } }} className="size-10" />
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </Field>
      <Field>
        <FieldLabel className={cn("font-normal text-muted-foreground", props.centered && "justify-center")}>{t.shape}</FieldLabel>
        <ToggleGroup aria-label={t.shape} value={[props.shape]} onValueChange={(v) => pick(v as AvatarShape[], props.onShapeChange)} spacing={2} className={cn("flex-wrap", props.centered && "justify-center")}>
          {(Object.keys(AGENT_SHAPES) as AvatarShape[]).map((s) => (
            <ToggleGroupItem
              key={s}
              value={s}
              aria-label={t.shapes[s]}
              title={t.shapes[s]}
              className="size-11 min-w-11 rounded-xl p-1 ring-offset-2 ring-offset-background aria-pressed:ring-2 aria-pressed:ring-foreground"
            >
              <AgentAvatar agent={{ avatar: { color: props.color, shape: s } }} className="size-9" />
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </Field>
    </FieldGroup>
  );
}

/** Figma « Premier agent » / « Nouvel agent »: the shape as a row of the Identité card, picked from a menu on the spot. */
export function ShapeRow({ shape, color, onChange }: { shape: AvatarShape; color: string; onChange: (shape: AvatarShape) => void }) {
  const t = useT(shapeMessages);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<SettingsItem interactive label={t.shape} value={t.shapes[shape]} />} />
      <DropdownMenuContent align="end" className="w-48">
        <DropdownMenuGroup>
          <DropdownMenuRadioGroup value={shape} onValueChange={(v) => onChange(v as AvatarShape)}>
            {(Object.keys(AGENT_SHAPES) as AvatarShape[]).map((s) => (
              <DropdownMenuRadioItem key={s} value={s}>
                <AgentAvatar agent={{ avatar: { color, shape: s } }} className="size-4" />
                {t.shapes[s]}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** The colour as a row: its swatch on the right, the palette in a popover drawn in the agent's shape. */
export function ColorRow({ shape, color, onChange }: { shape: AvatarShape; color: string; onChange: (color: string) => void }) {
  const t = useT(shapeMessages);
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <SettingsItem interactive label={t.color}>
            <AgentAvatar agent={{ avatar: { color, shape: "circle" } }} className="size-4" />
          </SettingsItem>
        }
      />
      <PopoverContent align="end" className="w-auto p-2">
        <ToggleGroup
          aria-label={t.color}
          value={[agentAccent(color)]}
          onValueChange={(v) => {
            const next = (v as string[])[0];
            if (!next) return;
            onChange(next);
            setOpen(false);
          }}
          spacing={1}
          className="grid grid-cols-4"
        >
          {avatarColors.map((c) => (
            <ToggleGroupItem key={c} value={c} aria-label={c} className="size-10 min-w-10 rounded-xl p-1">
              <AgentAvatar agent={{ avatar: { color: c, shape } }} className="size-8" />
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </PopoverContent>
    </Popover>
  );
}
