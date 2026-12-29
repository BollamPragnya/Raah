"use client";

import { useEffect, useRef, useState } from "react";
import { UserCheck, Users, ChevronDown, Check } from "lucide-react";
import { api, errorText } from "@/lib/api";
import { useQuery } from "@tanstack/react-query";

interface ConsultantProfile {
  userId: string;
  name: string | null;
  email: string | null;
  openCount: number;
  active: boolean;
}

interface LeadReassignDropdownProps {
  leadId: string;
  currentAssigneeId: string | null;
  currentAssigneeName?: string | null;
  onReassigned: () => void;
  compact?: boolean;
}

export function LeadReassignDropdown({
  leadId,
  currentAssigneeId,
  currentAssigneeName,
  onReassigned,
  compact = false,
}: LeadReassignDropdownProps) {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  // Fetch all consultants
  const { data: consultants = [] } = useQuery<ConsultantProfile[]>({
    queryKey: ["consultants-pool"],
    queryFn: () => api<ConsultantProfile[]>("ops/consultants"),
    staleTime: 60_000,
  });

  // Close on outside click
  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    if (open) {
      document.addEventListener("mousedown", handleClickOutside);
    }
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, [open]);

  async function handleSelect(userId?: string) {
    if (userId === currentAssigneeId) {
      setOpen(false);
      return;
    }
    setLoading(true);
    try {
      await api(`ops/leads/${leadId}/assign`, {
        method: "POST",
        body: { userId: userId || undefined },
      });
      onReassigned();
      setOpen(false);
    } catch (err: unknown) {
      alert(errorText(err));
    } finally {
      setLoading(false);
    }
  }

  const displayName = currentAssigneeName
    ? currentAssigneeName.split(" ")[0]
    : "Team Queue";

  return (
    <div className="relative inline-block text-left" ref={containerRef}>
      <button
        type="button"
        disabled={loading}
        onClick={(e) => {
          e.stopPropagation();
          setOpen((prev) => !prev);
        }}
        title="Click to reassign consultant"
        className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium transition cursor-pointer ${
          currentAssigneeId
            ? "bg-blue-50 text-blue-700 hover:bg-blue-100 border border-blue-200"
            : "bg-amber-50 text-amber-800 hover:bg-amber-100 border border-amber-200 font-semibold"
        } ${compact ? "max-w-[130px]" : "max-w-[180px]"} truncate`}
      >
        <span className="truncate">{loading ? "Updating..." : displayName}</span>
        <ChevronDown size={11} className="shrink-0 opacity-60" />
      </button>

      {open && (
        <div
          onClick={(e) => e.stopPropagation()}
          className="absolute right-0 bottom-full mb-1 z-50 w-56 rounded-xl bg-white shadow-xl border border-border py-1 text-xs animate-in fade-in zoom-in-95 duration-150"
        >
          <div className="px-3 py-1.5 border-b border-border/60 text-[10px] font-bold text-muted uppercase tracking-wider">
            Reassign Lead
          </div>

          {/* Unassigned Option */}
          <button
            type="button"
            onClick={() => handleSelect(undefined)}
            className="flex w-full items-center justify-between px-3 py-1.5 text-left hover:bg-surface-2 transition cursor-pointer text-foreground"
          >
            <div className="flex items-center gap-2">
              <Users size={13} className="text-amber-600" />
              <span className="font-medium">Team Queue (Unassigned)</span>
            </div>
            {!currentAssigneeId && <Check size={13} className="text-primary font-bold" />}
          </button>

          <div className="my-1 border-t border-border/60" />

          {/* Consultants List */}
          <div className="max-h-48 overflow-y-auto">
            {consultants.length === 0 ? (
              <div className="px-3 py-2 text-center text-muted text-[11px]">No consultants found</div>
            ) : (
              consultants.map((c) => {
                const isSelected = c.userId === currentAssigneeId;
                const label = c.name || c.email?.split("@")[0] || c.userId.slice(0, 8);
                return (
                  <button
                    key={c.userId}
                    type="button"
                    onClick={() => handleSelect(c.userId)}
                    className={`flex w-full items-center justify-between px-3 py-1.5 text-left hover:bg-surface-2 transition cursor-pointer ${
                      isSelected ? "bg-primary/5 text-primary font-bold" : "text-foreground"
                    }`}
                  >
                    <div className="flex items-center gap-2 truncate">
                      <UserCheck size={13} className={isSelected ? "text-primary" : "text-muted"} />
                      <span className="truncate">{label}</span>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0 ml-2">
                      <span className="text-[10px] text-muted font-mono bg-surface-2 px-1 rounded">
                        {c.openCount} open
                      </span>
                      {isSelected && <Check size={13} className="text-primary font-bold" />}
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
