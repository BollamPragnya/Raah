"use client";
import { notFound } from "next/navigation";
import { use } from "react";
import { CatalogueEditor } from "@/components/catalogue/editor";
import { NewPage, PageEditor } from "@/components/cms/page-editor";
import { EDITABLE, EditableType } from "@/lib/cms";

export default function EditPage({ params }: { params: Promise<{ type: string; id: string }> }) {
  const { type, id } = use(params);
  if (id !== "new" && !/^[0-9a-f-]{36}$/i.test(id)) notFound();
  // CMS pages are built from blocks, so they have their own editor.
  if (type === "pages") return id === "new" ? <NewPage /> : <PageEditor id={id} />;
  if (!(EDITABLE as readonly string[]).includes(type)) notFound();
  return <CatalogueEditor type={type as EditableType} id={id} />;
}
