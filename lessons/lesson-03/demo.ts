import { bytesStream, toolStream } from './fixture.ts'
import { decodeChat } from './adapter.ts'
for await (const chunk of decodeChat(bytesStream(toolStream, 2))) console.log(chunk)
