import React, { useEffect, useState } from 'react';
import { Image } from 'expo-image';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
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
}) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [uri]);
  const sourceUri = uri && !failed ? photoSizeUrl(uri, size) : generatedProductPhotoUri(name);

  return (
    <View accessible accessibilityRole="image" accessibilityLabel={name} style={[style, styles.container]}>
      <Image
        source={{ uri: sourceUri }}
        style={StyleSheet.absoluteFill}
        contentFit="contain"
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
