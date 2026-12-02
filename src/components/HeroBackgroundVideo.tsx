"use client";

import { useState, ReactNode } from "react";

interface HeroBackgroundVideoProps {
  posterBase: string;
  videoClassName?: string;
  children?: ReactNode;
}

export default function HeroBackgroundVideo({
  posterBase,
  videoClassName = "",
  children,
}: HeroBackgroundVideoProps) {
  const [posterVisible, setPosterVisible] = useState(true);

  return (
    <>
      <picture className="absolute inset-0 z-10">
        <source
          srcSet="/videos/posters/splash-intro-poster-640.webp 640w, /videos/posters/splash-intro-poster-1280.webp 1280w, /videos/posters/splash-intro-poster-1920.webp 1920w"
          sizes="100vw"
          type="image/webp"
        />
        <img
          src={posterBase}
          alt=""
          className={`absolute inset-0 h-full w-full object-cover transition-opacity duration-700 ${
            posterVisible ? "opacity-100" : "opacity-0"
          }`}
          fetchPriority="high"
          decoding="sync"
          sizes="100vw"
          srcSet={`${posterBase} 1920w`}
        />
      </picture>
      <video
        className={`absolute inset-0 z-0 h-full w-full object-cover ${videoClassName}`}
        autoPlay
        muted
        loop
        playsInline
        preload="metadata"
        onPlaying={() => setPosterVisible(false)}
      >
        {children}
      </video>
    </>
  );
}
