import type { AdvisorGesture, CastFrame, SceneAdvisor, ScenePet } from './scenes/index'

// The scene's cast beside the hero: the pet that trails it, and Jev's advisor.

export const petFrameOf = (
  pet: ScenePet,
  tick: number,
  isResting: boolean,
  isPetted: boolean
): CastFrame => {
  if (isPetted) {
    return pet.happy
  }
  const walking = pet.frames[Math.floor(tick / 3) % pet.frames.length]
  return (isResting ? pet.frames[0] : walking) ?? pet.happy
}

/** Jev's advisor as the scene draws it now: its sprite, the gesture playing and its words. */
export type AdvisorPose = {
  sprite: SceneAdvisor
  gesture?: AdvisorGesture
  /** Ticks since the gesture started. */
  age: number
  /** '' draws no bubble. */
  bubble: string
}

export const advisorFrameOf = (pose: AdvisorPose, tick: number): CastFrame => {
  const gestured = pose.gesture === undefined ? undefined : pose.sprite.gestures?.[pose.gesture]
  const frames = pose.sprite.frames
  return gestured ?? frames[Math.floor(tick / 8) % frames.length] ?? []
}
