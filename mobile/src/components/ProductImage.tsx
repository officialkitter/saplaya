import React, { useEffect, useState } from 'react';
import { Image } from 'expo-image';
import { StyleSheet, View, type LayoutChangeEvent, type StyleProp, type ViewStyle } from 'react-native';
import type { PhotoFrame } from '../types';

/** Filled photos lose a hair at each edge, so stray borders and scan lines never show. */
export function trimmedFrame<T extends { x: number; y: number; w: number; h: number }>(frame: T, mode: 'cover' | 'contain'): T {
  if (mode !== 'cover') return frame;
  return { ...frame, x: frame.x + frame.w * 0.02, y: frame.y + frame.h * 0.02, w: frame.w * 0.96, h: frame.h * 0.96 };
}

/** Where to draw the photo so its box covers (fill) or fits (white) a tile of this size. */
export function framedRect(box: PhotoFrame, tileWidth: number, tileHeight: number, mode: 'cover' | 'contain') {
  const frame = trimmedFrame(box, mode);
  const across = tileWidth / frame.w;
  const down = (tileHeight * frame.ratio) / frame.h;
  // A small product on white keeps a little white around it.
  const width = mode === 'cover' ? Math.max(across, down) : Math.min(across, down) * 0.86;
  const height = width / frame.ratio;
  return {
    position: 'absolute' as const,
    width,
    height,
    left: tileWidth / 2 - width * (frame.x + frame.w / 2),
    top: tileHeight / 2 - height * (frame.y + frame.h / 2),
  };
}
import { generatedProductPhotoUri, photoSizeUrl } from '../lib/product-images';

/**
 * The product's own photo on white, at the size the screen needs (small for lists, medium for
 * the product screen) so it stays light on mobile data. When there is no photo, or it fails, a
 * clean white tile with the name: never a stock photo that could show a different product.
 */
export default function ProductImage({
  uri,
  name,
  style,
  size = 400,
  fit = 'white',
  frame,
}: {
  uri: string | null | undefined;
  name: string;
  style: StyleProp<ViewStyle>;
  /** Kept for callers; the tile is drawn in the platform colours. */
  fallbackColor?: string;
  iconColor?: string;
  iconSize?: number;
  /** 400 for cards and thumbnails, 800 for the large product photo. */
  size?: 400 | 800;
  /** 'fill' covers the tile (photos with their own background); 'white' keeps the whole product on white. */
  fit?: 'fill' | 'white';
  /** Zoom into this box: the picture inside white padding, or a small product on white. */
  frame?: PhotoFrame | null;
}) {
  const [tile, setTile] = useState<{ width: number; height: number } | null>(null);
  const onLayout = (event: LayoutChangeEvent) => {
    const { width, height } = event.nativeEvent.layout;
    setTile((current) => (current && current.width === width && current.height === height ? current : { width, height }));
  };
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [uri]);
  const sourceUri = uri && !failed ? photoSizeUrl(uri, size) : generatedProductPhotoUri(name);

  return (
    <View accessible accessibilityRole="image" accessibilityLabel={name} style={[style, styles.container]} onLayout={frame ? onLayout : undefined}>
      <Image
        source={{ uri: sourceUri }}
        style={frame && tile && uri && !failed ? framedRect(frame, tile.width, tile.height, fit === 'fill' ? 'cover' : 'contain') : StyleSheet.absoluteFill}
        contentFit={fit === 'fill' && uri && !failed ? 'cover' : 'contain'}
        cachePolicy="memory-disk"
        transition={180}
        onError={() => setFailed(true)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { overflow: 'hidden', backgroundColor: '#FFFFFF' },
});
