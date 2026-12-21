"use client";

import Image from "next/image";
import { useState } from "react";

export function ProductCardImage({
  src,
  alt,
  priority = false,
}: {
  src: string | null;
  alt: string;
  priority?: boolean;
}) {
  const [failed, setFailed] = useState(false);

  if (!src || failed) {
    return (
      <Image
        src="/images/categories/electrical.jpg"
        alt={alt}
        fill
        sizes="(max-width: 640px) 45vw, (max-width: 1024px) 30vw, 240px"
        className="product-card-image"
        loading={priority ? "eager" : "lazy"}
        unoptimized
      />
    );
  }

  return (
    <Image
      src={src}
      alt={alt}
      fill
      sizes="(max-width: 640px) 45vw, (max-width: 1024px) 30vw, 240px"
      className="product-card-image"
      loading={priority ? "eager" : "lazy"}
      unoptimized
      onError={() => setFailed(true)}
    />
  );
}
