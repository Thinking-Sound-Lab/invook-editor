// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { ArrowRight } from "lucide-react";
import { FeatureTabs } from "@/components/site/feature-tabs";
import { HeroEditor } from "@/components/site/hero-editor";
import {
  CreatorsAndAgents,
  ExportCallout,
  FinalCall,
  HowItWorks,
  OpenSource,
  Pricing,
  Questions,
  ReadsTheTake,
  VideoKinds,
} from "@/components/site/sections";
import { SiteButton } from "@/components/site/site-button";
import { SiteFooter } from "@/components/site/site-footer";
import { SiteHeader } from "@/components/site/site-header";
import { START_HREF } from "@/components/site/site-links";

/**
 * The website: what Invook does for people who talk to camera, in the
 * neutral, magenta-accented look of ADR 0044.
 */
export function MarketingPage() {
  return (
    <div className="min-h-svh bg-site-canvas font-body text-site-strong antialiased">
      <SiteHeader />
      <main>
        <Hero />
        <VideoKinds />
        <HowItWorks />
        <ExportCallout />
        <ReadsTheTake />
        <section className="site-section bg-site-surface">
          <div className="site-container">
            <FeatureTabs />
          </div>
        </section>
        <div className="h-14 bg-site-canvas md:h-[72px] lg:h-24" />
        <CreatorsAndAgents />
        <OpenSource />
        <Pricing />
        <FinalCall />
        <Questions />
      </main>
      <SiteFooter />
    </div>
  );
}

function Hero() {
  return (
    <section className="relative isolate overflow-x-clip bg-site-canvas pt-12 pb-14 md:pt-[88px] md:pb-[72px] lg:pt-[112px]">
      <div className="site-container flex flex-col gap-12 md:gap-16 lg:gap-20">
        <div className="flex flex-col gap-8">
          <div className="flex flex-col gap-5">
            <h1 className="title-xl max-w-[18ch] text-site-strong">
              The <span className="whitespace-nowrap">rough-cut</span> editor{" "}
              <span className="text-site-normal">
                for <span className="whitespace-nowrap">talking-head</span> video
              </span>
            </h1>
            <p className="text-lead max-w-[46rem] text-site-normal">
              Upload one take or ten. Invook cuts every silence, filler word and retake, then hands
              you a timeline to fine-tune frame by frame and export in the shape you shot.
            </p>
          </div>
          <div className="flex flex-wrap gap-3">
            <SiteButton href={START_HREF} variant="brand" size="lg" icon={<ArrowRight />}>
              Start free trial
            </SiteButton>
            <SiteButton href="#how" variant="secondary" size="lg">
              See how it works
            </SiteButton>
          </div>
        </div>
        <HeroEditor />
        <WorksWith />
      </div>
    </section>
  );
}

function WorksWith() {
  const tools = ["Claude", "ChatGPT", "Cursor", "Claude Code", "Any MCP client"];
  return (
    <div className="flex flex-col gap-5 border-t border-site-line pt-8 lg:flex-row lg:items-center lg:justify-between">
      <p className="text-[17px] text-site-weak lg:text-[18px]">
        Edit here, or from <span className="text-site-strong">the AI tools you already use</span>
      </p>
      <ul className="flex flex-wrap gap-x-8 gap-y-3">
        {tools.map((tool) => (
          <li
            key={tool}
            className="font-title text-[19px] tracking-[-0.02em] text-site-normal lg:text-[21px]"
          >
            {tool}
          </li>
        ))}
      </ul>
    </div>
  );
}
