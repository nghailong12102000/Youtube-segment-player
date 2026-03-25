// Content script for YouTube Segment Player
console.log('YouTube Segment Player: Content script loaded');

let currentVideoId = null;
let currentPlaylistId = null;
let videoElement = null;
let segmentConfig = null;
let isSeeking = false;
let lastAutoSkipAt = 0;

// Detect playlist and video
function parseUrl() {
  const urlParams = new URLSearchParams(window.location.search);
  return {
    videoId: urlParams.get('v'),
    playlistId: urlParams.get('list')
  };
}

// Convert time string to seconds
function parseDuration(durationStr) {
  if (!durationStr) return 0;
  const parts = durationStr.trim().split(':').map(Number);
  if (parts.length === 3) {
    return parts[0] * 3600 + parts[1] * 60 + parts[2];
  } else if (parts.length === 2) {
    return parts[0] * 60 + parts[1];
  }
  return 0;
}

// Extract playlist from DOM
function extractPlaylist() {
  const { playlistId } = parseUrl();
  if (!playlistId) return null;

  const playlistItems = document.querySelectorAll('ytd-playlist-panel-video-renderer');
  const videos = [];
  
  playlistItems.forEach(item => {
    const titleEl = item.querySelector('#video-title');
    const linkEl = item.querySelector('a#wc-endpoint');
    const thumbEl = item.querySelector('img');
    const durationEl = item.querySelector('ytd-thumbnail-overlay-time-status-renderer span');
    
    if (titleEl && linkEl) {
      const url = new URL(linkEl.href);
      const vId = url.searchParams.get('v');
      const duration = parseDuration(durationEl ? durationEl.textContent : '0:00');

      videos.push({
        videoId: vId,
        title: titleEl.textContent.trim(),
        thumbnail: thumbEl ? thumbEl.src : '',
        duration: duration
      });
    }
  });

  return {
    playlistId,
    videos
  };
}

// Send playlist to side panel
function broadcastPlaylist() {
  const data = extractPlaylist();
  if (data && data.videos.length > 0) {
    chrome.runtime.sendMessage({
      type: 'PLAYLIST_CONTEXT_RESPONSE',
      payload: data
    }).catch(() => {});
  }
}

// Hook into video player
function hookVideoPlayer() {
  videoElement = document.querySelector('video');
  if (!videoElement) {
    setTimeout(hookVideoPlayer, 1000);
    return;
  }

  videoElement.addEventListener('timeupdate', handleTimeUpdate);
  videoElement.addEventListener('loadedmetadata', handleVideoLoad);
}

function handleVideoLoad() {
  const { videoId } = parseUrl();
  if (videoId !== currentVideoId) {
    currentVideoId = videoId;
    loadSegmentConfig(videoId);
    chrome.runtime.sendMessage({
      type: 'CURRENT_VIDEO_CHANGED',
      payload: { videoId }
    }).catch(() => {});
  }
}

function loadSegmentConfig(videoId) {
  chrome.storage.local.get(['segments'], (result) => {
    const segments = result.segments || {};
    segmentConfig = segments[videoId];
    
    if (segmentConfig && segmentConfig.enabled && videoElement) {
      if (videoElement.currentTime < segmentConfig.start) {
        isSeeking = true;
        videoElement.currentTime = segmentConfig.start;
        setTimeout(() => isSeeking = false, 500);
      }
    }
  });
}

function handleTimeUpdate() {
  if (!segmentConfig || !segmentConfig.enabled || !videoElement || isSeeking) return;

  const currentTime = videoElement.currentTime;
  
  // Enforce start
  if (currentTime < segmentConfig.start - 1) {
    isSeeking = true;
    videoElement.currentTime = segmentConfig.start;
    setTimeout(() => isSeeking = false, 500);
  } 
  // Enforce end
  else if (segmentConfig.end && currentTime >= segmentConfig.end) {
    const now = Date.now();
    if (now - lastAutoSkipAt > 2000) {
      lastAutoSkipAt = now;
      skipToNext();
    }
  }
}

function skipToNext() {
  const nextButton = document.querySelector('.ytp-next-button');
  if (nextButton) {
    nextButton.click();
  } else {
    // Fallback: find next video in playlist and navigate
    const { videoId } = parseUrl();
    const data = extractPlaylist();
    if (data) {
      const currentIndex = data.videos.findIndex(v => v.videoId === videoId);
      if (currentIndex !== -1 && currentIndex < data.videos.length - 1) {
        const nextVideo = data.videos[currentIndex + 1];
        window.location.href = `/watch?v=${nextVideo.videoId}&list=${data.playlistId}`;
      }
    }
  }
}

// Listen for messages from side panel
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === 'GET_PLAYLIST_CONTEXT') {
    broadcastPlaylist();
  } else if (message.type === 'PREVIEW_TIME') {
    const { videoId, time } = message.payload;
    const { videoId: currentId } = parseUrl();
    if (videoId === currentId && videoElement) {
      isSeeking = true;
      videoElement.currentTime = time;
      videoElement.play();
      setTimeout(() => isSeeking = false, 500);
    }
  } else if (message.type === 'SEGMENT_UPDATED') {
    const { videoId } = message.payload;
    const { videoId: currentId } = parseUrl();
    if (videoId === currentId) {
      loadSegmentConfig(videoId);
    }
  }
});

// Observe DOM for SPA navigation
const observer = new MutationObserver(() => {
  const { videoId, playlistId } = parseUrl();
  if (videoId !== currentVideoId || playlistId !== currentPlaylistId) {
    currentVideoId = videoId;
    currentPlaylistId = playlistId;
    broadcastPlaylist();
    hookVideoPlayer();
  }
});

observer.observe(document.body, { childList: true, subtree: true });

// Initial setup
setTimeout(() => {
  broadcastPlaylist();
  hookVideoPlayer();
}, 2000);
