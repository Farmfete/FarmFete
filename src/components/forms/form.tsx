"use client";

import { createContext, useActionState, useContext, useEffect, useId, useRef, useTransition, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

export type FormState = { ok?: boolean; message?: string; error?: string; fieldErrors?: Record<string, string> } | undefined;
type Action = (prev: FormState, form: FormData) => Promise<FormState>;

const Ctx = createContext<{ errors: Record<string, string>; pending: boolean }>({ errors: {}, pending: false });

/**
 * A form bound to a server action. Submits without React's automatic reset, so what the
 * user typed survives a validation error. `resetOnSuccess` clears it after a create.
 */
export function ActionForm({
  action, children, submitLabel = "Save", pendingLabel = "Saving…", resetOnSuccess = false, className, danger = false, encType,
}: {
  action: Action; children?: ReactNode; submitLabel?: string; pendingLabel?: string; resetOnSuccess?: boolean;
  className?: string; danger?: boolean; encType?: "multipart/form-data";
}) {
  const [state, dispatch, pending] = useActionState(action, undefined);
  const [, startTransition] = useTransition();
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state?.ok && resetOnSuccess) ref.current?.reset();
  }, [state, resetOnSuccess]);
  return (
    <Ctx.Provider value={{ errors: state?.fieldErrors ?? {}, pending }}>
      <form
        ref={ref}
        encType={encType}
        className={cn("space-y-4", className)}
        onSubmit={(e) => {
          e.preventDefault();
          const data = new FormData(e.currentTarget);
          startTransition(() => dispatch(data));
        }}
      >
        {children}
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" disabled={pending} variant={danger ? "destructive" : "default"}>{pending ? pendingLabel : submitLabel}</Button>
          <Status state={state} />
        </div>
      </form>
    </Ctx.Provider>
  );
}

function Status({ state }: { state: FormState }) {
  if (state?.error) return <p role="alert" className="text-sm text-destructive">{state.error}</p>;
  if (state?.ok) return <p role="status" className="text-sm text-primary">{state.message ?? "Saved."}</p>;
  return null;
}

function useField(name: string) {
  const { errors, pending } = useContext(Ctx);
  const id = useId();
  return { id, error: errors[name], pending };
}

function FieldShell({ id, label, hint, error, children, className }: { id: string; label: ReactNode; hint?: ReactNode; error?: string; children: ReactNode; className?: string }) {
  return (
    <div className={cn("space-y-1.5", className)}>
      <Label htmlFor={id}>{label}</Label>
      {children}
      {error ? <p id={`${id}-err`} className="text-xs text-destructive">{error}</p> : hint ? <p id={`${id}-hint`} className="text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

type InputProps = Omit<React.ComponentProps<"input">, "name" | "id"> & { name: string; label: ReactNode; hint?: ReactNode; className?: string };

export function Field({ name, label, hint, className, ...rest }: InputProps) {
  const { id, error } = useField(name);
  return (
    <FieldShell id={id} label={label} hint={hint} error={error} className={className}>
      <Input id={id} name={name} aria-invalid={error ? true : undefined} aria-describedby={error ? `${id}-err` : hint ? `${id}-hint` : undefined} {...rest} />
    </FieldShell>
  );
}

export function TextArea({ name, label, hint, className, ...rest }: Omit<React.ComponentProps<"textarea">, "name" | "id"> & { name: string; label: ReactNode; hint?: ReactNode }) {
  const { id, error } = useField(name);
  return (
    <FieldShell id={id} label={label} hint={hint} error={error} className={className}>
      <textarea
        id={id} name={name} aria-invalid={error ? true : undefined}
        className="min-h-28 w-full rounded-md border bg-transparent px-3 py-2 text-sm shadow-xs outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 aria-invalid:border-destructive"
        {...rest}
      />
    </FieldShell>
  );
}

export function Select({ name, label, hint, options, className, ...rest }: Omit<React.ComponentProps<"select">, "name" | "id"> & {
  name: string; label: ReactNode; hint?: ReactNode; options: { value: string; label: string }[];
}) {
  const { id, error } = useField(name);
  return (
    <FieldShell id={id} label={label} hint={hint} error={error} className={className}>
      <select id={id} name={name} aria-invalid={error ? true : undefined} className="h-9 w-full rounded-md border bg-transparent px-3 text-sm shadow-xs aria-invalid:border-destructive" {...rest}>
        {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </FieldShell>
  );
}

export function Checkbox({ name, label, hint, defaultChecked, value }: { name: string; label: ReactNode; hint?: ReactNode; defaultChecked?: boolean; value?: string }) {
  const { id, error } = useField(name);
  return (
    <div className="space-y-0.5">
      <label htmlFor={id} className="flex items-center gap-2 text-sm">
        <input id={id} type="checkbox" name={name} value={value} defaultChecked={defaultChecked} className="size-4 accent-primary" />
        {label}
      </label>
      {error ? <p className="text-xs text-destructive">{error}</p> : hint ? <p className="pl-6 text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

/** A one-button form (release, remove, approve) with an optional confirm prompt. */
export function ActionButton({ action, label, pendingLabel, danger, confirm }: { action: Action; label: string; pendingLabel?: string; danger?: boolean; confirm?: string }) {
  const [state, dispatch, pending] = useActionState(action, undefined);
  const [, startTransition] = useTransition();
  return (
    <form
      className="inline-flex flex-wrap items-center gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (confirm && !window.confirm(confirm)) return;
        const data = new FormData(e.currentTarget);
        startTransition(() => dispatch(data));
      }}
    >
      <Button type="submit" size="sm" variant={danger ? "destructive" : "outline"} disabled={pending}>{pending ? (pendingLabel ?? "Working…") : label}</Button>
      {state?.error ? <span role="alert" className="text-sm text-destructive">{state.error}</span> : null}
      {state?.ok ? <span role="status" className="text-sm text-primary">{state.message}</span> : null}
    </form>
  );
}
