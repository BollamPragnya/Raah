"use client";
import type { ChangeEvent } from "react";
import { useRefusedEditCaret } from "@/hooks/use-validated-search";
import { applyEdit, type Edit } from "@/lib/admin-form-validation";

/**
 * For a field that refuses text which can never be valid. Returns what the field should now hold: the edit when it is
 * allowed, or what was there when it is refused, with the cursor put back where the edit was made.
 */
export function useGuardedEdit() {
  const refuseCaret = useRefusedEditCaret();
  return function guarded(event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>, current: string, blocked: (text: string) => string | undefined): Edit {
    const deleting = ((event.nativeEvent as InputEvent).inputType ?? "").startsWith("delete");
    const edit = applyEdit(event.target.value, current, deleting, blocked);
    if (edit.refused) refuseCaret(event.target, current.length);
    return edit;
  };
}
