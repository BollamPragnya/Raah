/** Public contact details shown in the header, footer and help prompts. */
export const SITE = {
  name: "Raah",
  tagline: "Find your way",
  phone: "+91 9742810053",
  phoneHref: "tel:+919742810053",
  email: "anytymfly@gmail.com",
  location: "Electronic City, Bengaluru",
  /** Corporate office, shown in the footer, contact page and FAQ. */
  address: "9, Shilpa Ananya Tech Park, 3 & 6, 1st Floor, ClayWorks, Near Infosys Gate 1, Electronic City Phase I, Konappana Agrahara, Bengaluru, Karnataka 560100",
  whatsappHref: "https://wa.me/919742810053",
  /** The company behind Raah, named in the legal pages. */
  legalName: "Truerize IQ Strategic Solutions Private Limited",
  registeredAddress: "No. 40, 6th Sector, 12th Main, Near BDA Complex, HSR Layout, Bengaluru, Karnataka 560102",
  /** Official social profiles, shown in the footer. The label picks the icon: Facebook, Instagram, LinkedIn, YouTube, X or Threads. */
  social: [
    { href: "https://www.instagram.com/anytymfly/", label: "Instagram" },
    { href: "https://www.facebook.com/AnyTymFly/", label: "Facebook" },
    { href: "https://in.linkedin.com/company/anytymfly", label: "LinkedIn" },
    { href: "https://www.youtube.com/channel/UCUsoGxq_nrNFU3pDQte2iqg", label: "YouTube" },
  ] as Array<{ href: string; label: string }>,
} as const;
