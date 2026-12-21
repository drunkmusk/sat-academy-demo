import type { Metadata } from "next";
import Trial from "./Trial";

export const metadata: Metadata = {
  title: { absolute: "Free SAT practice test | Sample Prep Demo" },
  description:
    "Take a free sample SAT practice test. Get an estimated score and step-by-step explanations for every question.",
};
export default function Page() {
  return <Trial />;
}
