import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Clapperboard, Film, Megaphone, Scissors, Sparkles } from 'lucide-react';
import {
  Button,
  InlineBanner,
  Select,
  Surface,
  Textarea,
} from '../../components/ui/primitives.tsx';
import { ApiError, avinnaApi } from '../../lib/api-client.ts';

interface BriefResult {
  title: string;
  summary: string;
  sections: Array<{ heading: string; content: string }>;
  modelUsed: string;
}

function GeminiBriefPlanner({
  mode,
  heading,
  placeholder,
  formats,
}: {
  mode: 'video_script' | 'ad_campaign' | 'short_film_storyboard';
  heading: string;
  placeholder: string;
  formats: string[];
}) {
  const [brief, setBrief] = useState('');
  const [format, setFormat] = useState(formats[0] ?? '');
  const [result, setResult] = useState<BriefResult | null>(null);
  const [errorState, setErrorState] = useState<{
    tone: 'error' | 'warning';
    title: string;
    message: string;
  } | null>(null);

  const mutation = useMutation({
    mutationFn: () => avinnaApi.generateCreativeBrief({ mode, brief: brief.trim(), format }),
    onSuccess: (res) => {
      setResult(res);
      setErrorState(null);
    },
    onError: (err) => {
      if (err instanceof ApiError && err.code === 'QUOTA_EXHAUSTED') {
        setErrorState({
          tone: 'warning',
          title: 'Free-Tier Quota Reached',
          message: err.message,
        });
        return;
      }
      setErrorState({
        tone: 'error',
        title: 'Gemini Brief Error',
        message: err instanceof Error ? err.message : 'Unable to generate brief.',
      });
    },
  });

  return (
    <div className="space-y-4">
      <Surface className="p-5 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-base font-semibold text-white">{heading}</h3>
            <p className="text-xs text-[#8E8EA4]">
              Active pre-production planning powered by Google Gemini free-tier intelligence.
            </p>
          </div>
          <Select
            className="w-full sm:w-56"
            value={format}
            onChange={(e) => setFormat(e.target.value)}
          >
            {formats.map((f) => (
              <option key={f} value={f}>
                {f}
              </option>
            ))}
          </Select>
        </div>

        <Textarea
          rows={3}
          value={brief}
          onChange={(e) => setBrief(e.target.value)}
          placeholder={placeholder}
        />

        {errorState ? (
          <InlineBanner
            tone={errorState.tone}
            title={errorState.title}
            message={errorState.message}
          />
        ) : null}

        <Button
          variant="primary"
          size="sm"
          disabled={brief.trim().length < 5 || mutation.isPending}
          onClick={() => mutation.mutate()}
        >
          <Sparkles className="w-4 h-4" />
          {mutation.isPending ? 'Generating Treatment...' : 'Generate Treatment with Gemini'}
        </Button>
      </Surface>

      {result ? (
        <Surface className="p-6 space-y-4">
          <div className="space-y-1">
            <div className="text-xs text-[#C4B5FD]">Generated via {result.modelUsed}</div>
            <h4 className="font-display text-xl font-semibold text-white">{result.title}</h4>
            <p className="text-sm text-[#B4B4C6] leading-relaxed">{result.summary}</p>
          </div>
          <div className="grid md:grid-cols-2 gap-4 pt-2">
            {result.sections.map((sec, idx) => (
              <div
                key={`${sec.heading}-${idx}`}
                className="rounded-lg bg-[#101016] border border-white/[0.07] p-4 space-y-1.5"
              >
                <div className="text-sm font-medium text-white">{sec.heading}</div>
                <p className="text-xs text-[#9E9EB2] leading-relaxed whitespace-pre-line">
                  {sec.content}
                </p>
              </div>
            ))}
          </div>
        </Surface>
      ) : null}
    </div>
  );
}

export function VideoStudioView() {
  return (
    <div className="space-y-6">
      <InlineBanner
        tone="info"
        title="Video Studio — Architecture & Pre-Production Stage"
        message="Independent video generation adapters (text-to-video, image-to-video, duration & aspect controls) are scheduled for Phase 2 once open-source free-tier video providers are connected. AVINNA never fabricates video outputs."
      />

      <Surface className="p-6 grid md:grid-cols-3 gap-6">
        {[
          {
            title: 'Independent Video Router',
            desc: 'Isolated from image providers so video models, durations, and async polling evolve cleanly.',
          },
          {
            title: 'Planned Controls',
            desc: 'Text-to-video, image-to-video keyframes, 4s–10s duration selection, and 16:9 / 9:16 framing.',
          },
          {
            title: 'Storage & Playback',
            desc: 'Rendered MP4 streams will store in generation_assets with project linking and downloads.',
          },
        ].map((item) => (
          <div key={item.title} className="space-y-1.5">
            <div className="flex items-center gap-2 text-sm font-medium text-white">
              <Film className="w-4 h-4 text-[#A78BFA]" />
              <span>{item.title}</span>
            </div>
            <p className="text-xs text-[#8E8EA4] leading-relaxed">{item.desc}</p>
          </div>
        ))}
      </Surface>

      <GeminiBriefPlanner
        mode="video_script"
        heading="Video Shotlist & Script Architect"
        placeholder="Describe your video sequence (e.g., 15-second camera push through mist-covered pine forest into a lit glass studio)..."
        formats={['16:9 Cinema (15s)', '9:16 Vertical Reel (15s)', '1:1 Square Loop (8s)']}
      />
    </div>
  );
}

export function AIClipperView() {
  return (
    <div className="space-y-6">
      <InlineBanner
        tone="info"
        title="AI Clipper — In Development (FFmpeg Media Pipeline)"
        message="Automated highlight detection, vertical 9:16 extraction, subtitle burn-in, and FFmpeg export require server-side worker queues scheduled after core media storage stabilization."
      />

      <Surface className="p-6 grid sm:grid-cols-2 lg:grid-cols-4 gap-5">
        {[
          { step: '01. Ingest & Probe', detail: 'Validated video upload and FFprobe stream metadata inspection.' },
          { step: '02. Transcript & Scenes', detail: 'Timestamped speech transcription and shot boundary detection.' },
          { step: '03. Smart Reframe', detail: '9:16 vertical crop tracking and highlight clip extraction.' },
          { step: '04. Subtitle & Export', detail: 'FFmpeg ASS/SRT subtitle rendering and H.264 MP4 download.' },
        ].map((stage) => (
          <div key={stage.step} className="space-y-1.5">
            <div className="flex items-center gap-2 text-sm font-medium text-white">
              <Scissors className="w-4 h-4 text-[#A78BFA]" />
              <span>{stage.step}</span>
            </div>
            <p className="text-xs text-[#8E8EA4] leading-relaxed">{stage.detail}</p>
          </div>
        ))}
      </Surface>
    </div>
  );
}

export function AdvertisingStudioView() {
  return (
    <div className="space-y-6">
      <InlineBanner
        tone="info"
        title="Advertising Studio — Pre-Production Active, Video Assembly Planned"
        message="Campaign copywriting and creative briefs are live via Gemini. Automated promotional video compositing and multi-format batch ad renders are in Phase 2 development."
      />

      <Surface className="p-6 grid sm:grid-cols-3 gap-6">
        {[
          { title: 'Product Ingestion', detail: 'Planned product cutout uploads and brand surface presets.' },
          { title: 'Ad Copy & Scripts', detail: 'Available below with Gemini for hooks, scripts, and visual frames.' },
          { title: 'Campaign Formats', detail: 'Planned 1:1 feed, 9:16 story, and 16:9 pre-roll campaign exports.' },
        ].map((col) => (
          <div key={col.title} className="space-y-1.5">
            <div className="flex items-center gap-2 text-sm font-medium text-white">
              <Megaphone className="w-4 h-4 text-[#A78BFA]" />
              <span>{col.title}</span>
            </div>
            <p className="text-xs text-[#8E8EA4] leading-relaxed">{col.detail}</p>
          </div>
        ))}
      </Surface>

      <GeminiBriefPlanner
        mode="ad_campaign"
        heading="Campaign Brief & Ad Script Generator"
        placeholder="Describe your product and target audience (e.g., matte anodized aluminum studio desk lamp for industrial designers)..."
        formats={['9:16 Social Hook (15s)', '1:1 Product Launch', '16:9 Brand Spot (30s)']}
      />
    </div>
  );
}

export function ShortFilmStudioView() {
  return (
    <div className="space-y-6">
      <InlineBanner
        tone="info"
        title="Short Film Studio — Story & Storyboard Treatment Active"
        message="Scene-by-scene video rendering, character voice sync, and FFmpeg timeline assembly are planned for Phase 2. You can draft structured 4-scene treatments and storyboards today."
      />

      <Surface className="overflow-hidden grid lg:grid-cols-12 items-stretch">
        <div className="lg:col-span-7 p-6 space-y-3 flex flex-col justify-center">
          <div className="flex items-center gap-2 text-xs font-medium text-[#A78BFA]">
            <Clapperboard className="w-4 h-4" />
            <span>Production Pipeline Architecture</span>
          </div>
          <h3 className="font-display text-xl font-semibold text-white">
            From narrative treatment to scene-by-scene assembly.
          </h3>
          <p className="text-sm text-[#9E9EB2] leading-relaxed">
            Short Film Studio links Projects, Character Studio sheets, Image Studio keyframe
            storyboards, and future Video Studio shots into an exportable FFmpeg timeline.
          </p>
        </div>
        <div className="lg:col-span-5 min-h-[180px] bg-[#101016] border-t lg:border-t-0 lg:border-l border-white/[0.08]">
          <img
            src="/src/assets/images/avinna_film_storyboard_1797969875300.jpg"
            alt="AVINNA short film storyboard frames and lens optics"
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover"
          />
        </div>
      </Surface>

      <GeminiBriefPlanner
        mode="short_film_storyboard"
        heading="Short Film Scene & Storyboard Planner"
        placeholder="Describe your short film premise, tone, and protagonist..."
        formats={['4-Scene Short (2.39:1 Anamorphic)', '3-Act Micro Film (16:9)', 'Vertical Anthology (9:16)']}
      />
    </div>
  );
}
