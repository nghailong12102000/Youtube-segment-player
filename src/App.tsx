import React, { useEffect, useState, useCallback, useRef } from 'react';
import { storage, sendMessage, onMessage, isExtension } from './lib/chrome-api';
import { RangeSlider } from './components/RangeSlider';
import { Play, RotateCcw, Settings2, CheckCircle2, Clock } from 'lucide-react';

// Types
type Segment = {
  start: number;
  end: number;
  enabled: boolean;
  updatedAt: number;
};

type VideoContext = {
  videoId: string;
  title: string;
  thumbnail: string;
  duration: number;
};

type PlaylistContext = {
  playlistId: string;
  videos: VideoContext[];
};

function formatTime(seconds: number) {
  if (isNaN(seconds)) return '0:00';
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

function parseTimeString(str: string, max: number): number | null {
  if (!str) return null;
  const parts = str.trim().split(':').map(s => parseInt(s, 10));
  let secs = 0;
  if (parts.length === 2 && !isNaN(parts[0]) && !isNaN(parts[1])) {
    secs = parts[0] * 60 + parts[1];
  } else if (parts.length === 1 && !isNaN(parts[0])) {
    secs = parts[0];
  } else {
    return null;
  }
  return Math.min(Math.max(0, secs), max);
}

export default function App() {
  const [playlist, setPlaylist] = useState<PlaylistContext | null>(null);
  const [segments, setSegments] = useState<Record<string, Segment>>({});
  const [currentVideoId, setCurrentVideoId] = useState<string | null>(null);
  const [isMock, setIsMock] = useState(!isExtension);

  useEffect(() => {
    // Load initial data
    storage.get(['segments']).then((res: any) => {
      if (res.segments) setSegments(res.segments);
    });

    // Listen for messages from content script
    const handleMessage = (message: any) => {
      if (message.type === 'PLAYLIST_CONTEXT_RESPONSE') {
        setPlaylist(message.payload);
      } else if (message.type === 'CURRENT_VIDEO_CHANGED') {
        setCurrentVideoId(message.payload.videoId);
      }
    };

    onMessage.addListener(handleMessage);

    // Request playlist context
    sendMessage({ type: 'GET_PLAYLIST_CONTEXT' });

    // Mock data for preview if not in extension
    if (!isExtension) {
      setTimeout(() => {
        setPlaylist({
          playlistId: 'PL123',
          videos: [
            { videoId: 'v1', title: 'Lofi Hip Hop Radio - Beats to Relax/Study to', thumbnail: 'https://picsum.photos/seed/lofi/120/90', duration: 3600 },
            { videoId: 'v2', title: 'Synthwave Mix - Retrowave', thumbnail: 'https://picsum.photos/seed/synth/120/90', duration: 1800 },
            { videoId: 'v3', title: 'Chillstep Mix 2024', thumbnail: 'https://picsum.photos/seed/chill/120/90', duration: 2400 },
          ]
        });
        setCurrentVideoId('v1');
      }, 1000);
    }

    return () => {
      onMessage.removeListener(handleMessage);
    };
  }, []);

  const handleSegmentChange = useCallback((videoId: string, start: number, end: number, enabled: boolean) => {
    setSegments(prev => {
      const newSegments = {
        ...prev,
        [videoId]: { start, end, enabled, updatedAt: Date.now() }
      };
      
      // Save to storage
      storage.set({ segments: newSegments });
      
      // Notify content script
      sendMessage({ type: 'SEGMENT_UPDATED', payload: { videoId } });
      
      return newSegments;
    });
  }, []);

  const handlePreview = useCallback((videoId: string, time: number) => {
    sendMessage({ type: 'PREVIEW_TIME', payload: { videoId, time } });
  }, []);

  if (!playlist) {
    return (
      <div className="flex h-screen items-center justify-center bg-zinc-50 dark:bg-zinc-950">
        <div className="flex flex-col items-center gap-4 text-zinc-500">
          <Clock className="h-8 w-8 animate-pulse" />
          <p className="text-sm font-medium">Waiting for YouTube Playlist...</p>
          {isMock && <p className="text-xs opacity-50">Loading mock data...</p>}
        </div>
      </div>
    );
  }

  const customCount = Object.values(segments).filter((s: Segment) => s.enabled).length;

  return (
    <div className="flex h-screen flex-col bg-zinc-50 text-zinc-900 dark:bg-zinc-950 dark:text-zinc-100">
      {/* Header */}
      <header className="sticky top-0 z-10 border-b border-zinc-200 bg-white/80 px-4 py-3 backdrop-blur-md dark:border-zinc-800 dark:bg-zinc-900/80">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Settings2 className="h-5 w-5 text-red-600" />
            <h1 className="font-semibold tracking-tight">Segment Player</h1>
          </div>
          <div className="flex items-center gap-1.5 rounded-full bg-zinc-100 px-2.5 py-1 text-xs font-medium dark:bg-zinc-800">
            <CheckCircle2 className="h-3.5 w-3.5 text-green-500" />
            <span>{customCount} / {playlist.videos.length} custom</span>
          </div>
        </div>
      </header>

      {/* Playlist */}
      <div className="flex-1 overflow-y-auto p-3">
        <div className="flex flex-col gap-3">
          {playlist.videos.map((video) => (
            <TrackItem
              key={video.videoId}
              video={video}
              segment={segments[video.videoId]}
              isActive={currentVideoId === video.videoId}
              onChange={(start, end, enabled) => handleSegmentChange(video.videoId, start, end, enabled)}
              onPreview={(time) => handlePreview(video.videoId, time)}
            />
          ))}
        </div>
      </div>
    </div>
  );
}

// Track Item Component
const TrackItem: React.FC<{
  video: VideoContext;
  segment?: Segment;
  isActive: boolean;
  onChange: (start: number, end: number, enabled: boolean) => void;
  onPreview: (time: number) => void;
}> = ({
  video,
  segment,
  isActive,
  onChange,
  onPreview
}) => {
  const isEnabled = segment?.enabled ?? false;
  const start = segment?.start ?? 0;
  const end = segment?.end ?? video.duration;
  
  const [localRange, setLocalRange] = useState([start, end]);
  const [startStr, setStartStr] = useState(formatTime(start));
  const [endStr, setEndStr] = useState(formatTime(end));
  const previewTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  // Sync local state when props change
  useEffect(() => {
    setLocalRange([start, end]);
    setStartStr(formatTime(start));
    setEndStr(formatTime(end));
  }, [start, end]);

  const handleValueChange = (val: number[]) => {
    setLocalRange(val);
    setStartStr(formatTime(val[0]));
    setEndStr(formatTime(val[1]));
    
    // Throttle preview
    if (previewTimeoutRef.current) clearTimeout(previewTimeoutRef.current);
    previewTimeoutRef.current = setTimeout(() => {
      onPreview(val[0]); // Preview start time while dragging
    }, 250);
  };

  const handleValueCommit = (val: number[]) => {
    onChange(val[0], val[1], true); // Auto-enable on release
    onPreview(val[0]); // Preview start time on release
  };

  const toggleEnabled = () => {
    onChange(localRange[0], localRange[1], !isEnabled);
  };

  const resetSegment = () => {
    onChange(0, video.duration, false);
  };

  const handleStartBlur = () => {
    const parsed = parseTimeString(startStr, localRange[1]);
    if (parsed !== null) {
      const newRange = [parsed, localRange[1]];
      setLocalRange(newRange);
      setStartStr(formatTime(parsed));
      onChange(parsed, localRange[1], true);
      onPreview(parsed);
    } else {
      setStartStr(formatTime(localRange[0]));
    }
  };

  const handleEndBlur = () => {
    const parsed = parseTimeString(endStr, video.duration);
    if (parsed !== null && parsed >= localRange[0]) {
      const newRange = [localRange[0], parsed];
      setLocalRange(newRange);
      setEndStr(formatTime(parsed));
      onChange(localRange[0], parsed, true);
    } else {
      setEndStr(formatTime(localRange[1]));
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      e.currentTarget.blur();
    }
  };

  return (
    <div className={`flex flex-col gap-3 rounded-xl border p-3 transition-colors ${
      isActive 
        ? 'border-red-200 bg-red-50/50 dark:border-red-900/50 dark:bg-red-950/20' 
        : 'border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900'
    }`}>
      {/* Info Row */}
      <div className="flex gap-3">
        <div className="relative h-16 w-28 shrink-0 overflow-hidden rounded-md bg-zinc-100 dark:bg-zinc-800">
          <img src={video.thumbnail} alt="" className="h-full w-full object-cover" referrerPolicy="no-referrer" />
          <div className="absolute bottom-1 right-1 rounded bg-black/80 px-1 py-0.5 text-[10px] font-medium text-white">
            {formatTime(video.duration)}
          </div>
        </div>
        <div className="flex flex-1 flex-col justify-between py-0.5">
          <h3 className="line-clamp-2 text-sm font-medium leading-tight">{video.title}</h3>
          <div className="flex items-center justify-between">
            <button
              onClick={toggleEnabled}
              className={`text-xs font-medium transition-colors ${
                isEnabled ? 'text-red-600 dark:text-red-400' : 'text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-300'
              }`}
            >
              {isEnabled ? 'Segment Active' : 'Play Full'}
            </button>
            {isEnabled && (
              <button onClick={resetSegment} className="text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-300">
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Controls */}
      <div className={`flex flex-col gap-4 rounded-lg bg-zinc-50 p-3 dark:bg-zinc-950/50 ${!isEnabled && 'opacity-50 grayscale transition-all hover:grayscale-0'}`}>
        <div className="flex items-center justify-between text-xs font-medium tabular-nums text-zinc-500">
          <span>{formatTime(localRange[0])}</span>
          <span>{formatTime(localRange[1])}</span>
        </div>
        
        <RangeSlider
          min={0}
          max={Math.max(video.duration, 1)}
          step={1}
          value={localRange}
          onValueChange={handleValueChange}
          onValueCommit={handleValueCommit}
        />
        
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <label className="text-xs font-medium text-zinc-500">Start</label>
            <input
              type="text"
              value={startStr}
              onChange={(e) => setStartStr(e.target.value)}
              onBlur={handleStartBlur}
              onKeyDown={handleKeyDown}
              className="w-14 rounded border border-zinc-200 bg-white px-2 py-1 text-center text-xs font-medium tabular-nums focus:border-red-500 focus:outline-none focus:ring-1 focus:ring-red-500 dark:border-zinc-800 dark:bg-zinc-900"
            />
          </div>
          <div className="flex items-center gap-2">
            <label className="text-xs font-medium text-zinc-500">End</label>
            <input
              type="text"
              value={endStr}
              onChange={(e) => setEndStr(e.target.value)}
              onBlur={handleEndBlur}
              onKeyDown={handleKeyDown}
              className="w-14 rounded border border-zinc-200 bg-white px-2 py-1 text-center text-xs font-medium tabular-nums focus:border-red-500 focus:outline-none focus:ring-1 focus:ring-red-500 dark:border-zinc-800 dark:bg-zinc-900"
            />
          </div>
        </div>
      </div>
    </div>
  );
}
