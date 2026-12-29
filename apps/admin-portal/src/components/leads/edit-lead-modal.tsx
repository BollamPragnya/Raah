"use client";

import { useEffect, useState } from "react";
import { X, Calendar, DollarSign, MapPin, Phone, User, Mail, Users, FileText, CheckCircle2 } from "lucide-react";
import { api, errorText } from "@/lib/api";
import type { Lead } from "@/types/staff";

interface EditLeadModalProps {
  lead: Lead | null;
  isOpen: boolean;
  onClose: () => void;
  onSaved: () => void;
}

export function EditLeadModal({ lead, isOpen, onClose, onSaved }: EditLeadModalProps) {
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [destination, setDestination] = useState("");
  const [travellers, setTravellers] = useState<number>(2);
  const [budgetRupees, setBudgetRupees] = useState<string>("");
  const [travelFrom, setTravelFrom] = useState("");
  const [travelTo, setTravelTo] = useState("");
  const [notes, setNotes] = useState("");

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (lead) {
      setName(lead.name || "");
      setPhone(lead.phone || "");
      setEmail(lead.email || "");
      setDestination(lead.destinationInterest || lead.productTitle || "");
      setTravellers(lead.travellers || 2);
      const budgetAmount = lead.budgetPaise || lead.budgetMaxPaise;
      setBudgetRupees(budgetAmount ? String(Math.round(budgetAmount / 100)) : "");
      setTravelFrom(lead.travelFrom ? lead.travelFrom.slice(0, 10) : "");
      setTravelTo(lead.travelTo ? lead.travelTo.slice(0, 10) : "");
      setNotes(lead.notes || "");
      setError("");
    }
  }, [lead]);

  if (!isOpen || !lead) return null;

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!lead) return;
    setSaving(true);
    setError("");

    try {
      const budgetPaise = budgetRupees ? Math.round(Number(budgetRupees) * 100) : undefined;
      await api(`ops/leads/${lead.id}/edit`, {
        method: "PUT",
        body: {
          name: name.trim() || undefined,
          phone: phone.trim() || undefined,
          email: email.trim() || undefined,
          destinationInterest: destination.trim() || undefined,
          travellers: travellers ? Number(travellers) : undefined,
          budgetPaise: budgetPaise && !isNaN(budgetPaise) ? budgetPaise : undefined,
          travelFrom: travelFrom || undefined,
          travelTo: travelTo || undefined,
          notes: notes.trim() || undefined,
        },
      });
      onSaved();
      onClose();
    } catch (err: unknown) {
      setError(errorText(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 animate-in fade-in duration-200"
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-2xl rounded-2xl bg-white shadow-2xl border border-border overflow-hidden animate-in zoom-in-95 duration-200"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-border bg-surface-2/60">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-lg font-bold text-foreground">Edit Lead Record</h2>
              <span className="px-2 py-0.5 rounded text-xs font-mono font-bold bg-primary/10 text-primary">
                {lead.reference || lead.id.slice(0, 8)}
              </span>
            </div>
            <p className="text-xs text-muted mt-0.5">
              Admin supervisory override: all modifications are logged to the immutable audit trail.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-muted hover:text-foreground hover:bg-border/60 transition cursor-pointer"
          >
            <X size={18} />
          </button>
        </div>

        {/* Form */}
        <form onSubmit={handleSave} className="p-6 space-y-4">
          {error && (
            <div className="p-3 rounded-xl bg-red-50 text-red-700 border border-red-200 text-xs font-medium">
              {error}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {/* Customer Name */}
            <div>
              <label className="block text-xs font-bold text-foreground mb-1">
                Customer Name
              </label>
              <div className="relative">
                <User size={15} className="absolute left-3 top-2.5 text-muted" />
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Rahul Sharma"
                  className="w-full pl-9 pr-3 py-2 text-sm rounded-xl border border-border bg-white focus:outline-hidden focus:ring-2 focus:ring-primary/20 focus:border-primary transition"
                />
              </div>
            </div>

            {/* Mobile Phone */}
            <div>
              <label className="block text-xs font-bold text-foreground mb-1">
                Mobile Phone
              </label>
              <div className="relative">
                <Phone size={15} className="absolute left-3 top-2.5 text-muted" />
                <input
                  type="tel"
                  required
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="+91 98765 43210"
                  className="w-full pl-9 pr-3 py-2 text-sm rounded-xl border border-border bg-white focus:outline-hidden focus:ring-2 focus:ring-primary/20 focus:border-primary transition font-mono"
                />
              </div>
            </div>

            {/* Email Address */}
            <div>
              <label className="block text-xs font-bold text-foreground mb-1">
                Email Address
              </label>
              <div className="relative">
                <Mail size={15} className="absolute left-3 top-2.5 text-muted" />
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="customer@example.com"
                  className="w-full pl-9 pr-3 py-2 text-sm rounded-xl border border-border bg-white focus:outline-hidden focus:ring-2 focus:ring-primary/20 focus:border-primary transition"
                />
              </div>
            </div>

            {/* Destination / Enquiry */}
            <div>
              <label className="block text-xs font-bold text-foreground mb-1">
                Destination / Package Interest
              </label>
              <div className="relative">
                <MapPin size={15} className="absolute left-3 top-2.5 text-muted" />
                <input
                  type="text"
                  required
                  value={destination}
                  onChange={(e) => setDestination(e.target.value)}
                  placeholder="e.g. Dubai 5D4N Luxury Package"
                  className="w-full pl-9 pr-3 py-2 text-sm rounded-xl border border-border bg-white focus:outline-hidden focus:ring-2 focus:ring-primary/20 focus:border-primary transition"
                />
              </div>
            </div>

            {/* Travellers */}
            <div>
              <label className="block text-xs font-bold text-foreground mb-1">
                Travellers (Pax Count)
              </label>
              <div className="relative">
                <Users size={15} className="absolute left-3 top-2.5 text-muted" />
                <input
                  type="number"
                  min={1}
                  max={100}
                  value={travellers}
                  onChange={(e) => setTravellers(Math.max(1, parseInt(e.target.value) || 1))}
                  className="w-full pl-9 pr-3 py-2 text-sm rounded-xl border border-border bg-white focus:outline-hidden focus:ring-2 focus:ring-primary/20 focus:border-primary transition"
                />
              </div>
            </div>

            {/* Budget in INR */}
            <div>
              <label className="block text-xs font-bold text-foreground mb-1">
                Expected Budget (₹ INR)
              </label>
              <div className="relative">
                <span className="absolute left-3 top-2.5 text-xs font-bold text-muted">₹</span>
                <input
                  type="number"
                  min={0}
                  step={1000}
                  value={budgetRupees}
                  onChange={(e) => setBudgetRupees(e.target.value)}
                  placeholder="e.g. 75000"
                  className="w-full pl-9 pr-3 py-2 text-sm rounded-xl border border-border bg-white focus:outline-hidden focus:ring-2 focus:ring-primary/20 focus:border-primary transition font-mono"
                />
              </div>
            </div>

            {/* Travel Date From */}
            <div>
              <label className="block text-xs font-bold text-foreground mb-1">
                Travel Date (Start)
              </label>
              <div className="relative">
                <Calendar size={15} className="absolute left-3 top-2.5 text-muted" />
                <input
                  type="date"
                  value={travelFrom}
                  onChange={(e) => setTravelFrom(e.target.value)}
                  className="w-full pl-9 pr-3 py-2 text-sm rounded-xl border border-border bg-white focus:outline-hidden focus:ring-2 focus:ring-primary/20 focus:border-primary transition"
                />
              </div>
            </div>

            {/* Travel Date To */}
            <div>
              <label className="block text-xs font-bold text-foreground mb-1">
                Travel Date (End)
              </label>
              <div className="relative">
                <Calendar size={15} className="absolute left-3 top-2.5 text-muted" />
                <input
                  type="date"
                  value={travelTo}
                  onChange={(e) => setTravelTo(e.target.value)}
                  className="w-full pl-9 pr-3 py-2 text-sm rounded-xl border border-border bg-white focus:outline-hidden focus:ring-2 focus:ring-primary/20 focus:border-primary transition"
                />
              </div>
            </div>
          </div>

          {/* Admin Notes */}
          <div>
            <label className="block text-xs font-bold text-foreground mb-1">
              Internal Supervisory &amp; Customer Notes
            </label>
            <div className="relative">
              <FileText size={15} className="absolute left-3 top-3 text-muted" />
              <textarea
                rows={3}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Add special trip preferences, visa requirements, or internal routing notes..."
                className="w-full pl-9 pr-3 py-2 text-sm rounded-xl border border-border bg-white focus:outline-hidden focus:ring-2 focus:ring-primary/20 focus:border-primary transition"
              />
            </div>
          </div>

          {/* Footer Actions */}
          <div className="flex items-center justify-end gap-3 pt-3 border-t border-border">
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              className="px-4 py-2 text-xs font-bold rounded-xl border border-border hover:bg-surface-2 transition cursor-pointer text-muted hover:text-foreground"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 px-5 py-2 text-xs font-bold rounded-xl bg-primary text-white hover:bg-primary/90 shadow-sm transition cursor-pointer disabled:opacity-50"
            >
              <CheckCircle2 size={14} />
              <span>{saving ? "Saving Changes..." : "Save Lead Details"}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
