import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Download,
  Pause,
  Play,
  Scissors,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  Button,
  ConfirmDialog,
  EmptyState,
  InlineBanner,
  Input,
  Select,
  Skeleton,
  Surface,
  Textarea,
} from '../../components/ui/primitives.tsx';
import { avinnaApi } from '../../lib/api-client.ts';
import { formatShortDate } from '../../lib/utils.ts';
import type { ClipAspectRatio, ClipCropPosition, ClipperJobRecord } from '../../shared/types.ts';

function formatSec(sec: number): string {
  const s = Math.max(0, sec);
  const mins = Math.floor(s / 60);
  const rem = (s % 60).toFixed(1).padStart(4, '0');
  return `${mins}:${rem}`;
}

export function AIClipperView() {
  const queryClient = useQueryClient();
  const videoRef = useRef<HTMLVideoElement | null>(null);

  const [selectedJobId, setSelectedJobId] = useState<string | null>(null);
  const [uploadTitle, setUploadTitle] = useState('');
  const [projectId, setProjectId] = useState('');

  // Playback & clip controls
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [clipName, setClipName] = useState('Highlight Clip 1');
  const [startSec, setStartSec] = useState(0);
  const [endSec, setEndSec] = useState(5);
  const [aspectRatio, setAspectRatio] = useState<ClipAspectRatio>('original');
  const [cropPosition, setCropPosition] = useState<ClipCropPosition>('center');
  const [subtitleText, setSubtitleText] = useState('');

  const [pendingDeleteJob, setPendingDeleteJob] = useState<ClipperJobRecord | null>(null);
  const [banner, setBanner] = useState<{ tone: 'error' | 'warning' | 'success'; title: string; message: string } | null>(null);

  const clipperQuery = useQuery({ queryKey: ['clipper-jobs'], queryFn: avinnaApi.listClipperJobs });
  const projectsQuery = useQuery({ queryKey: ['projects'], queryFn: avinnaApi.listProjects });

  const jobs = clipperQuery.data?.jobs ?? [];
  const caps = clipperQuery.data?.capabilities;
  const activeJob = jobs.find((j) => j.id === selectedJobId) ?? jobs[0] ?? null;

  useEffect(() => {
    if (activeJob) {
      setStartSec(0);
      setEndSec(Math.min(Math.max(1, activeJob.sourceDurationSec || 5), 10));
      setCurrentTime(0);
      setIsPlaying(false);
    }
  }, [activeJob?.id]);

  const uploadMutation = useMutation({
    mutationFn: (file: File) =>
      avinnaApi.uploadClipperVideo(file, {
        title: uploadTitle.trim() || file.name.replace(/\.[^.]+$/, ''),
        projectId: projectId || null,
      }),
    onSuccess: async (res) => {
      setUploadTitle('');
      setSelectedJobId(res.job.id);
      setBanner({
        tone: 'success',
        title: 'Video Uploaded & Inspected',
        message: `${res.job.sourceFilename} (${res.job.sourceWidth}x${res.job.sourceHeight}, ${res.job.sourceDurationSec}s)`,
      });
      await queryClient.invalidateQueries({ queryKey: ['clipper-jobs'] });
    },
    onError: (err) => {
      setBanner({
        tone: 'error',
        title: 'Video Upload Failed',
        message: err instanceof Error ? err.message : 'Unable to upload or probe video.',
      });
    },
  });

  const exportClipMutation = useMutation({
    mutationFn: () => {
      if (!activeJob) throw new Error('Select a source video first.');
      return avinnaApi.exportClipperClip(activeJob.id, {
        name: clipName.trim() || 'Exported Clip',
        startSec,
        endSec,
        aspectRatio,
        cropPosition,
        subtitleText,
      });
    },
    onSuccess: async (res) => {
      setBanner({
        tone: 'success',
        title: 'FFmpeg Export Complete',
        message: `"${res.clip.name}" exported (${Math.round(res.clip.fileSizeBytes / 1024)} KB MP4).`,
      });
      await queryClient.invalidateQueries({ queryKey: ['clipper-jobs'] });
    },
    onError: (err) => {
      setBanner({
        tone: 'error',
        title: 'FFmpeg Export Failed',
        message: err instanceof Error ? err.message : 'FFmpeg clip processing failed.',
      });
    },
  });

  const deleteClipMutation = useMutation({
    mutationFn: ({ jobId, clipId }: { jobId: string; clipId: string }) =>
      avinnaApi.deleteClipperClip(jobId, clipId),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['clipper-jobs'] }),
  });

  const deleteJobMutation = useMutation({
    mutationFn: avinnaApi.deleteClipperJob,
    onSuccess: async () => {
      setPendingDeleteJob(null);
      await queryClient.invalidateQueries({ queryKey: ['clipper-jobs'] });
    },
  });

  const handleVideoFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    uploadMutation.mutate(file);
  };

  const togglePlay = () => {
    const el = videoRef.current;
    if (!el) return;
    if (el.paused) {
      void el.play();
      setIsPlaying(true);
    } else {
      el.pause();
      setIsPlaying(false);
    }
  };

  const seekTo = (sec: number) => {
    const el = videoRef.current;
    if (!el) return;
    el.currentTime = sec;
    setCurrentTime(sec);
  };

  return (
    <div className="space-y-6">
      {caps && (!caps.ffmpegAvailable || !caps.ffprobeAvailable) ? (
        <InlineBanner tone="warning" title="FFmpeg Binary Unavailable" message={caps.summary} />
      ) : null}

      <Surface className="p-5 sm:p-6 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="text-xs font-medium text-[#A78BFA]">AI Clipper · Real FFmpeg Video Pipeline</div>
            <h2 className="font-display text-xl font-semibold text-white">
              Upload, Trim, Crop Aspect Ratios, Burn Subtitles & Export MP4
            </h2>
            <p className="text-sm text-[#9E9EB2]">
              Server-side FFprobe metadata inspection and FFmpeg H.264/AAC encoding with custom In/Out timestamps.
            </p>
          </div>
        </div>

        <div className="grid sm:grid-cols-3 gap-3 pt-2 border-t border-white/[0.08]">
          <Input
            placeholder="Video Title (Optional)"
            value={uploadTitle}
            onChange={(e) => setUploadTitle(e.target.value)}
          />
          <Select value={projectId} onChange={(e) => setProjectId(e.target.value)}>
            <option value="">Unassigned Project</option>
            {(projectsQuery.data?.projects ?? []).map((p) => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </Select>
          <label className="h-10 px-4 rounded-lg bg-[#8B5CF6] hover:bg-[#7C3AED] text-white text-xs font-medium inline-flex items-center justify-center gap-2 cursor-pointer">
            <Upload className="w-4 h-4" />
            <span>{uploadMutation.isPending ? 'Uploading & Probing...' : 'Upload Video (MP4/WebM/MOV)'}</span>
            <input
              type="file"
              accept="video/mp4,video/webm,video/quicktime"
              disabled={uploadMutation.isPending}
              onChange={handleVideoFileChange}
              className="hidden"
            />
          </label>
        </div>
      </Surface>

      {banner ? <InlineBanner tone={banner.tone} title={banner.title} message={banner.message} /> : null}

      {clipperQuery.isLoading ? (
        <Skeleton className="h-64" />
      ) : jobs.length === 0 ? (
        <EmptyState
          icon={<Scissors className="w-5 h-5" />}
          title="No source videos uploaded"
          description="Upload an MP4, WebM, or MOV file to scrub its timeline, set trim points, crop to 9:16/1:1/16:9, burn subtitles, and export."
        />
      ) : (
        <div className="grid xl:grid-cols-12 gap-6 items-start">
          {/* Source Selector Sidebar */}
          <Surface className="xl:col-span-3 p-4 space-y-2.5">
            <div className="text-xs font-medium text-[#C4B5FD]">Uploaded Sources ({jobs.length})</div>
            {jobs.map((job) => (
              <div
                key={job.id}
                onClick={() => setSelectedJobId(job.id)}
                className={`p-3 rounded-lg border cursor-pointer flex items-center justify-between gap-2 ${
                  activeJob?.id === job.id
                    ? 'border-[#A78BFA] bg-[#8B5CF6]/10'
                    : 'border-white/10 bg-[#101016] hover:border-white/25'
                }`}
              >
                <div className="min-w-0">
                  <div className="text-sm font-medium text-white truncate">{job.title}</div>
                  <div className="text-[11px] text-[#84849A] tabular-nums">
                    {job.sourceWidth}x{job.sourceHeight} · {formatSec(job.sourceDurationSec)} · {job.clips.length} clips
                  </div>
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={(e) => {
                    e.stopPropagation();
                    setPendingDeleteJob(job);
                  }}
                >
                  <Trash2 className="w-3.5 h-3.5 text-[#FCA5A5]" />
                </Button>
              </div>
            ))}
          </Surface>

          {/* Main Video Timeline & Clip Exporter */}
          <div className="xl:col-span-9 space-y-6">
            {activeJob ? (
              <>
                <Surface className="p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#9E9EB2] tabular-nums">
                    <div>
                      <span className="text-white font-medium">{activeJob.title}</span> · {activeJob.sourceFilename}
                    </div>
                    <div>
                      {activeJob.sourceWidth}x{activeJob.sourceHeight} · {activeJob.sourceFps} fps ·{' '}
                      {formatSec(activeJob.sourceDurationSec)} · {Math.round(activeJob.sourceFileSizeBytes / 1024)} KB
                    </div>
                  </div>

                  <div className="bg-black rounded-lg overflow-hidden border border-white/10">
                    <video
                      ref={videoRef}
                      src={activeJob.sourcePublicUrl}
                      controls
                      onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
                      onPlay={() => setIsPlaying(true)}
                      onPause={() => setIsPlaying(false)}
                      className="w-full max-h-[360px]"
                    />
                  </div>

                  {/* Interactive Timeline Scrubber */}
                  <div className="space-y-2 bg-[#101016] p-3.5 rounded-lg border border-white/[0.08]">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <Button variant="secondary" size="sm" onClick={togglePlay}>
                          {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                          {isPlaying ? 'Pause' : 'Play'}
                        </Button>
                        <span className="text-xs text-[#C4C4D4] tabular-nums">
                          {formatSec(currentTime)} / {formatSec(activeJob.sourceDurationSec)}
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => setStartSec(Number(currentTime.toFixed(2)))}
                        >
                          Set Start ({formatSec(currentTime)})
                        </Button>
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => setEndSec(Number(Math.max(currentTime, startSec + 0.5).toFixed(2)))}
                        >
                          Set End ({formatSec(currentTime)})
                        </Button>
                      </div>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={Math.max(1, activeJob.sourceDurationSec)}
                      step={0.05}
                      value={currentTime}
                      onChange={(e) => seekTo(Number(e.target.value))}
                      className="w-full accent-[#8B5CF6]"
                      aria-label="Video timeline scrubber"
                    />
                  </div>

                  {/* Clip Parameters */}
                  <div className="grid sm:grid-cols-2 lg:grid-cols-5 gap-3">
                    <div className="space-y-1">
                      <label className="block text-xs text-[#9E9EB2]">Clip Name</label>
                      <Input value={clipName} onChange={(e) => setClipName(e.target.value)} />
                    </div>
                    <div className="space-y-1">
                      <label className="block text-xs text-[#9E9EB2]">Start (sec)</label>
                      <Input
                        type="number"
                        step="0.1"
                        min={0}
                        value={startSec}
                        onChange={(e) => setStartSec(Math.max(0, Number(e.target.value)))}
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="block text-xs text-[#9E9EB2]">End (sec)</label>
                      <Input
                        type="number"
                        step="0.1"
                        min={0.5}
                        value={endSec}
                        onChange={(e) => setEndSec(Math.max(0.5, Number(e.target.value)))}
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="block text-xs text-[#9E9EB2]">Aspect Ratio</label>
                      <Select
                        value={aspectRatio}
                        onChange={(e) => setAspectRatio(e.target.value as ClipAspectRatio)}
                      >
                        <option value="original">Original</option>
                        <option value="9:16">9:16 Vertical</option>
                        <option value="16:9">16:9 Landscape</option>
                        <option value="1:1">1:1 Square</option>
                        <option value="4:5">4:5 Social</option>
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <label className="block text-xs text-[#9E9EB2]">Crop Anchor</label>
                      <Select
                        value={cropPosition}
                        onChange={(e) => setCropPosition(e.target.value as ClipCropPosition)}
                      >
                        <option value="center">Center</option>
                        <option value="left">Left</option>
                        <option value="right">Right</option>
                        <option value="top">Top</option>
                        <option value="bottom">Bottom</option>
                      </Select>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label className="block text-xs text-[#9E9EB2]">
                      Subtitles / Captions Burn-In (plain lines or SRT timestamps)
                    </label>
                    <Textarea
                      rows={2}
                      placeholder="Enter subtitle lines (auto-timed across clip) or paste SRT timestamps..."
                      value={subtitleText}
                      onChange={(e) => setSubtitleText(e.target.value)}
                    />
                  </div>

                  <Button
                    variant="primary"
                    disabled={endSec <= startSec || exportClipMutation.isPending}
                    onClick={() => exportClipMutation.mutate()}
                  >
                    <Scissors className="w-4 h-4" />
                    {exportClipMutation.isPending
                      ? 'Processing with FFmpeg...'
                      : `Export Clip (${formatSec(startSec)} – ${formatSec(endSec)})`}
                  </Button>
                </Surface>

                {/* Exported Clips History */}
                <div className="space-y-3">
                  <h3 className="font-display text-base font-semibold text-white">
                    Exported Clips ({activeJob.clips.length})
                  </h3>
                  {activeJob.clips.length === 0 ? (
                    <div className="text-xs text-[#84849A]">No clips exported for this source video yet.</div>
                  ) : (
                    <div className="grid md:grid-cols-2 gap-4">
                      {activeJob.clips.map((clip) => (
                        <Surface key={clip.id} className="p-4 space-y-3">
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <div className="text-sm font-semibold text-white">{clip.name}</div>
                              <div className="text-xs text-[#84849A] tabular-nums">
                                {formatSec(clip.startSec)} – {formatSec(clip.endSec)} · {clip.aspectRatio} ({clip.cropPosition}) ·{' '}
                                {Math.round(clip.fileSizeBytes / 1024)} KB · {formatShortDate(clip.createdAt)}
                              </div>
                            </div>
                            <div className="flex items-center gap-1">
                              {clip.outputPublicUrl ? (
                                <a
                                  href={clip.outputPublicUrl}
                                  download={`${clip.name.replace(/[^a-z0-9-_]+/gi, '_')}.mp4`}
                                  className="p-2 rounded-lg text-[#C4B5FD] hover:bg-white/[0.06]"
                                  title="Download MP4"
                                >
                                  <Download className="w-4 h-4" />
                                </a>
                              ) : null}
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => deleteClipMutation.mutate({ jobId: activeJob.id, clipId: clip.id })}
                              >
                                <Trash2 className="w-3.5 h-3.5 text-[#FCA5A5]" />
                              </Button>
                            </div>
                          </div>
                          {clip.outputPublicUrl ? (
                            <video controls src={clip.outputPublicUrl} className="w-full rounded-lg bg-black max-h-56" />
                          ) : clip.errorMessage ? (
                            <div className="text-xs text-[#FCA5A5]">{clip.errorMessage}</div>
                          ) : null}
                        </Surface>
                      ))}
                    </div>
                  )}
                </div>
              </>
            ) : null}
          </div>
        </div>
      )}

      <ConfirmDialog
        open={pendingDeleteJob !== null}
        title="Delete Source Video & Clips"
        description={`Delete "${pendingDeleteJob?.title}" and all exported FFmpeg clips?`}
        confirmLabel="Delete Source"
        isPending={deleteJobMutation.isPending}
        onCancel={() => setPendingDeleteJob(null)}
        onConfirm={() => pendingDeleteJob && deleteJobMutation.mutate(pendingDeleteJob.id)}
      />
    </div>
  );
}
