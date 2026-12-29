import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { publicGet } from "@/lib/public-api";
import { DURATIONS } from "@/lib/holiday-filters";
import type { DestinationSummary } from "@/types/api";

export const metadata = { title: "Find my trip" };

export default async function TripMatch() {
  const places = await publicGet<DestinationSummary[]>("destinations", 300);
  return <section className="match-page">
    <div className="match-photo">
      <small>Raah / Trip planner</small>
      <h1>What feels like a holiday to you?</h1>
      <p>Choose as much or as little as you like. Leave a question open to see more routes.</p>
    </div>
    <form action="/search" method="get">
      <input type="hidden" name="type" value="package"/>
      <label>Where would you like to go?
        <select name="destination">
          <option value="">Anywhere</option>
          {places?.slice().sort((a,b)=>a.name.localeCompare(b.name)).map(p=><option value={p.slug} key={p.slug}>{p.name}</option>)}
        </select>
      </label>
      <fieldset><legend>What kind of trip?</legend>
        {["","Family","Honeymoon","Adventure","Group"].map(tag=><label key={tag}>
          <input className="sr-only" type="radio" name="tags" value={tag} defaultChecked={!tag}/>{tag || "Any style"}
        </label>)}
      </fieldset>
      <fieldset><legend>How long can you stay?</legend>
        {[{id:"", label:"Flexible"}, ...DURATIONS].map(d=><label key={d.id}>
          <input className="sr-only" type="radio" name="durations" value={d.id} defaultChecked={!d.id}/>{d.label}
        </label>)}
      </fieldset>
      <button>Show matching holidays <ArrowRight size={18}/></button>
      <Link href="/callback">Prefer a custom route? Request a call</Link>
    </form>
  </section>;
}
