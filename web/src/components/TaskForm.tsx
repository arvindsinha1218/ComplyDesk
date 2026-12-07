import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api, toDateInput, type Task } from "../lib/api";
import { ErrorText, Field, Modal } from "./ui";

/** Create or edit a remediation task. */
export default function TaskForm({ open, onClose, task, defaults }: { open: boolean; onClose: () => void; task?: Task | null; defaults?: Partial<Task> }) {
  const qc = useQueryClient();
  const init = task ?? defaults ?? {};
  const [form, setForm] = useState({
    title: init.title ?? "", description: init.description ?? "", requirementId: init.requirementId ?? "",
    severity: init.severity ?? "medium", status: init.status ?? "open", assignee: init.assignee ?? "", dueDate: toDateInput(init.dueDate),
  });
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setForm({ ...form, [k]: e.target.value });
  const save = useMutation({
    mutationFn: () => {
      const json = { ...form, requirementId: form.requirementId || null, assignee: form.assignee || null, description: form.description || null, dueDate: form.dueDate || null };
      return task ? api(`/tasks/${task.id}`, { method: "PATCH", json }) : api("/tasks", { method: "POST", json });
    },
    onSuccess: () => { ["tasks", "framework", "dashboard"].forEach((k) => qc.invalidateQueries({ queryKey: [k] })); onClose(); },
  });
  return (
    <Modal open={open} onClose={onClose} title={task ? "Edit task" : "New remediation task"}>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        <Field label="Title"><input className="input" value={form.title} onChange={set("title")} required minLength={2} /></Field>
        <Field label="Description"><textarea className="input" rows={3} value={form.description} onChange={set("description")} /></Field>
        <div className="grid grid-cols-3 gap-3">
          <Field label="Severity"><select className="input" value={form.severity} onChange={set("severity")}>{["critical", "high", "medium", "low"].map((s) => <option key={s}>{s}</option>)}</select></Field>
          <Field label="Status"><select className="input" value={form.status} onChange={set("status")}>{["open", "in_progress", "done"].map((s) => <option key={s} value={s}>{s.replace("_", " ")}</option>)}</select></Field>
          <Field label="Due date"><input type="date" className="input" value={form.dueDate} onChange={set("dueDate")} /></Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Assignee"><input className="input" value={form.assignee} onChange={set("assignee")} /></Field>
          <Field label="Requirement id (e.g. pci:11.4.1)"><input className="input" value={form.requirementId} onChange={set("requirementId")} /></Field>
        </div>
        {!form.dueDate && !task && <p className="text-xs text-slate-500">No due date → set by severity SLA (critical 15d, high 30d, medium 90d, low 180d).</p>}
        <ErrorText error={save.error} />
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-ghost" onClick={onClose}>Cancel</button>
          <button className="btn-primary" disabled={save.isPending}>Save</button>
        </div>
      </form>
    </Modal>
  );
}
