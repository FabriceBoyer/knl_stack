import type { Claim } from '../core/model'

const mediaProperties = /\.(jpe?g|png|svg|gif|tiff?|webp|ogg|oga|ogv|webm|wav|mp3|pdf|stl|map|tab|djvu)$/i
export const readableFacts = (claims: Claim[]) =>
  claims.filter((c) => c.value !== undefined && !mediaProperties.test(c.value) && !c.value.startsWith('Data:'))

export const imageUrl = (file: string, width: number) =>
  `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(file)}?width=${width}`
