"use client";

import { useActionState } from "react";
import { inviteStaffAction } from "./actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export function InviteForm({ properties }: { properties: { id: string; name: string }[] }) {
  const [state, action, pending] = useActionState(inviteStaffAction, undefined);
  return (
    <form action={action} className="grid gap-4 sm:grid-cols-2">
      <div className="space-y-2"><Label htmlFor="name">Name</Label><Input id="name" name="name" required /></div>
      <div className="space-y-2"><Label htmlFor="email">Email</Label><Input id="email" name="email" type="email" required /></div>
      <div className="space-y-2">
        <Label htmlFor="roleKey">Role</Label>
        <select id="roleKey" name="roleKey" className="h-10 w-full rounded-md border bg-transparent px-3 text-sm" defaultValue="caretaker">
          <option value="manager">Manager</option>
          <option value="caretaker">Caretaker</option>
          <option value="kitchen">Kitchen</option>
          <option value="owner">Owner / Admin</option>
        </select>
      </div>
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">Properties</legend>
        {properties.map((p) => (
          <label key={p.id} className="flex items-center gap-2 text-sm"><input type="checkbox" name="propertyIds" value={p.id} defaultChecked /> {p.name}</label>
        ))}
      </fieldset>
      <div className="sm:col-span-2 flex items-center gap-3">
        <Button type="submit" disabled={pending}>{pending ? "Sending invite…" : "Send invite"}</Button>
        {state?.ok ? <p role="status" className="text-sm text-primary">Invite sent.</p> : null}
        {state?.error ? <p role="alert" className="text-sm text-destructive">{state.error}</p> : null}
      </div>
    </form>
  );
}
