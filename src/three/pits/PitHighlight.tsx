/**
 * Pit Highlight Ring
 * Refined surface indicator hugging the carved walnut rim for selectable, hover,
 * active drop, continuation, capture, and four-seed bonus states.
 */

import React, { useMemo, useRef } from "react";
import * as THREE from "three";
import { useFrame } from "@react-three/fiber";
import { CARVED_BOARD_METRICS } from "../board/boardGeometryUtils";

export const SELECTABLE_HIGHLIGHT = "#FFE2A3";
export const SELECTABLE_OUTER_GLOW = "#F5C76A";
export const SELECTABLE_INNER_ACCENT = "#FFF6DF";
export const SELECTABLE_HOVER_HIGHLIGHT = "#FFF8E1";

export interface PitHighlightProps {
  isSelectable: boolean;
  isActiveDrop: boolean;
  isContinuationTarget: boolean;
  isCaptureTarget: boolean;
  isBonusAvailable: boolean;
  isHovered: boolean;
  holdProgress?: number;
}

export const PitHighlight: React.FC<PitHighlightProps> = ({
  isSelectable,
  isActiveDrop,
  isContinuationTarget,
  isCaptureTarget,
  isBonusAvailable,
  isHovered,
  holdProgress = 0,
}) => {
  const meshRef = useRef<THREE.Mesh>(null);
  const innerAccentRef = useRef<THREE.Mesh>(null);
  const outerGlowRef = useRef<THREE.Mesh>(null);

  const shouldHighlight =
    isSelectable ||
    isActiveDrop ||
    isContinuationTarget ||
    isCaptureTarget ||
    isBonusAvailable ||
    isHovered ||
    holdProgress > 0;

  const isSpecialAction = isCaptureTarget || isContinuationTarget || isBonusAvailable;
  const showSelectableTreatment = (isSelectable || isHovered) && !isActiveDrop;

  const color = useMemo(() => {
    if (isCaptureTarget) return new THREE.Color("#D95D43"); // Warm Crimson for capture
    if (isContinuationTarget) return new THREE.Color("#F5B841"); // Radiant Amber for continuation scoop
    if (isBonusAvailable) return new THREE.Color("#F2C14E"); // Warm Antique Gold for 4-seed bonus
    if (isActiveDrop) return new THREE.Color("#A7B69A"); // Muted Sage for active drop
    if (isHovered) return new THREE.Color(SELECTABLE_HOVER_HIGHLIGHT); // Bright Warm Ivory on hover
    if (isSelectable) return new THREE.Color(SELECTABLE_HIGHLIGHT); // Vivid Warm Ivory / Brass for legal pits
    return new THREE.Color("#ffffff");
  }, [isCaptureTarget, isBonusAvailable, isContinuationTarget, isActiveDrop, isHovered, isSelectable]);

  useFrame(({ clock }) => {
    if (!shouldHighlight) return;
    const t = clock.getElapsedTime();

    if (meshRef.current) {
      const material = meshRef.current.material as THREE.MeshBasicMaterial;
      if (material) {
        if (isSpecialAction) {
          const pulse = Math.sin(t * 4.2) * 0.12 + 0.88;
          material.opacity = 0.94 * pulse;
        } else if (isActiveDrop) {
          const pulse = Math.sin(t * 4.2) * 0.12 + 0.88;
          material.opacity = 0.86 * pulse;
        } else {
          // Gentle, steady breathing for selectable/hovered pits without distracting flicker
          const gentlePulse = Math.sin(t * 2.6) * 0.06 + 0.94;
          const baseOpacity = isHovered ? 0.96 : 0.88;
          material.opacity = baseOpacity * gentlePulse;
        }
      }
    }

    if (outerGlowRef.current) {
      const glowMat = outerGlowRef.current.material as THREE.MeshBasicMaterial;
      if (glowMat) {
        const gentlePulse = Math.sin(t * 2.6) * 0.08 + 0.92;
        glowMat.opacity = (isHovered ? 0.44 : 0.30) * gentlePulse;
      }
    }

    if (innerAccentRef.current) {
      const accentMat = innerAccentRef.current.material as THREE.MeshBasicMaterial;
      if (accentMat) {
        const gentlePulse = Math.sin(t * 2.6) * 0.05 + 0.95;
        accentMat.opacity = (isHovered ? 0.96 : 0.84) * gentlePulse;
      }
    }
  });

  if (!shouldHighlight) return null;

  const r = CARVED_BOARD_METRICS.pitRimRadius;
  const primaryInnerRadius = isSelectable || isHovered ? r - 0.055 : r - 0.048;
  const primaryOuterRadius = isSelectable || isHovered ? r + 0.06 : r + 0.048;
  const primaryInitialOpacity = isSpecialAction
    ? 0.92
    : isActiveDrop
      ? 0.86
      : isHovered
        ? 0.96
        : 0.88;

  return (
    <group name="pit-highlight-group">
      {/* Soft walnut-contrast outer halo for current player's selectable pits (safe for 6P spacing) */}
      {showSelectableTreatment && !isCaptureTarget && !isContinuationTarget && (
        <mesh
          ref={outerGlowRef}
          name="pit-selectable-outer-glow"
          position={[0, 0.008, 0]}
          rotation={[-Math.PI / 2, 0, 0]}
          renderOrder={1}
        >
          <ringGeometry args={[r + 0.048, r + 0.118, 48]} />
          <meshBasicMaterial
            color={isHovered ? SELECTABLE_INNER_ACCENT : SELECTABLE_OUTER_GLOW}
            transparent
            opacity={isHovered ? 0.44 : 0.30}
            depthWrite={false}
            polygonOffset
            polygonOffsetFactor={-1}
            polygonOffsetUnits={-1}
            side={THREE.DoubleSide}
          />
        </mesh>
      )}

      {/* Primary Pit Rim Ring (distinct per interaction state) */}
      <mesh
        ref={meshRef}
        name="pit-primary-highlight-ring"
        position={[0, 0.012, 0]}
        rotation={[-Math.PI / 2, 0, 0]}
        renderOrder={2}
      >
        <ringGeometry args={[primaryInnerRadius, primaryOuterRadius, 48]} />
        <meshBasicMaterial
          color={color}
          transparent
          opacity={primaryInitialOpacity}
          depthWrite={false}
          polygonOffset
          polygonOffsetFactor={-2}
          polygonOffsetUnits={-2}
          side={THREE.DoubleSide}
        />
      </mesh>

      {/* Secondary warm-ivory inner bezel accent for crisp TOP-view selectable readability without obscuring seeds */}
      {showSelectableTreatment && !isSpecialAction && (
        <mesh
          ref={innerAccentRef}
          name="pit-selectable-inner-accent"
          position={[0, 0.015, 0]}
          rotation={[-Math.PI / 2, 0, 0]}
          renderOrder={2}
        >
          <ringGeometry args={[r - 0.092, r - 0.062, 48]} />
          <meshBasicMaterial
            color={SELECTABLE_INNER_ACCENT}
            transparent
            opacity={isHovered ? 0.96 : 0.84}
            depthWrite={false}
            polygonOffset
            polygonOffsetFactor={-2}
            polygonOffsetUnits={-2}
            side={THREE.DoubleSide}
          />
        </mesh>
      )}

      {/* Secondary antique-brass accent inner rim cleanly distinguishing 4-seed claimable bonuses */}
      {isBonusAvailable && !isCaptureTarget && !isContinuationTarget && (
        <mesh
          name="pit-bonus-inner-accent"
          position={[0, 0.014, 0]}
          rotation={[-Math.PI / 2, 0, 0]}
          renderOrder={2}
        >
          <ringGeometry args={[r - 0.115, r - 0.068, 48]} />
          <meshBasicMaterial
            color="#C9972E"
            transparent
            opacity={0.82}
            depthWrite={false}
            polygonOffset
            polygonOffsetFactor={-2}
            polygonOffsetUnits={-2}
            side={THREE.DoubleSide}
          />
        </mesh>
      )}

      {/* Long-press circular bonus progress ring */}
      {holdProgress > 0 && (
        <mesh
          name="pit-hold-progress-ring"
          position={[0, 0.018, 0]}
          rotation={[-Math.PI / 2, 0, Math.PI / 2]}
          renderOrder={3}
        >
          <ringGeometry
            args={[
              r - 0.07,
              r + 0.07,
              48,
              1,
              0,
              Math.max(0.05, Math.min(1, holdProgress)) * Math.PI * 2,
            ]}
          />
          <meshBasicMaterial
            color="#F5B841"
            transparent
            opacity={0.95}
            depthWrite={false}
            polygonOffset
            polygonOffsetFactor={-3}
            polygonOffsetUnits={-3}
            side={THREE.DoubleSide}
          />
        </mesh>
      )}
    </group>
  );
};
