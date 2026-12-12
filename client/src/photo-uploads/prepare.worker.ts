import {convertToJpeg} from './prepare'

self.onmessage = async ({data}: MessageEvent<File>) => {
  try {
    self.postMessage(await convertToJpeg(data))
  } catch (error) {
    self.postMessage(error instanceof Error ? error.name : 'Error')
  }
}
