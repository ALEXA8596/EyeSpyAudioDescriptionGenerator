require("dotenv").config();

const { parse } = require("node-html-parser");
const textToSpeech = require("@google-cloud/text-to-speech").v1beta1;
const fs = require("fs");

const { GoogleGenAI } = require("@google/genai");
const { exec } = require("child_process");

function sanitizeFileName(name) {
  // if the name ends with a trailing space or period, remove it
  if (name.endsWith(" ") || name.endsWith(".")) {
    name = name.slice(0, -1);
  }
  return name.replace(/[\\/:*?"<>|]/g, "_");
}

async function getBodyText(url) {
  const response = await fetch(url);
  const html = await response.text();
  const root = parse(html);
  const bodyText = root.querySelector('body')?.text || "";
  // Remove excessive whitespace
  return bodyText.replace(/\s+/g, " ").trim();
}

async function getAnchorHrefs(url) {
  const response = await fetch(url);
  const html = await response.text();
  const root = parse(html);
  const anchors = root.querySelectorAll("a");
  const pageUrl = new URL(url);
  return Array.from(anchors)
    .map((anchor) => anchor.getAttribute('href'))
    .filter((href) => {
      try {
        const linkUrl = new URL(href, pageUrl);
        // Exclude links that point to the same page (ignoring hash)
        return (
          linkUrl.origin + linkUrl.pathname !==
          pageUrl.origin + pageUrl.pathname
        );
      } catch {
        return false;
      }
    });
}

async function getPriorityLinks(originalUrl, urls, useHackClub = false) {
  if (!useHackClub) {
    console.log("Using Google GenAI to prioritize links...");
    const client = new GoogleGenAI({
      vertexai: true,
      project: process.env.GOOGLE_PROJECT_ID,
      location: process.env.GOOGLE_LOCATION || "us-central1",
      credentials: {
        client_email: process.env.GOOGLE_CLIENT_EMAIL,
        private_key: process.env.GOOGLE_PRIVATE_KEY.replace(/\\n/g, "\n"),
      },
    });

    const response = await client.models.generateContent({
      model: "gemini-2.0-flash-lite",
      contents: [
        {
          role: "user",
          text: `You will be provided URLs from the main page of a website for an organization. Determine which links may contain important information related to the organization. Examples include "/about", "/events", "/blog", "/programs", and "/services". Try to limit the number of links to around 5 links. You do not need to fill 5 links if there are not that many relevant links. Return the links in the following format: ["Link1", "Link2", "Link3"]. Do not return anything else other than the JSON array. \n Here are the links: \n ${urls.join(
            ", "
          )}`,
        },
      ],
      config: {
        responseMimeType: "application/json",
      },
    });

    // console.log(
    //   "Google GenAI response:",
    //   await JSON.stringify(response, null, 2)
    // );
    const prioritizedLinks = await JSON.parse(response.text);
    // The AI might return relative paths, so we need to resolve them against the original URL.
    const pageUrl = new URL(originalUrl); // Assuming the first URL is the base
    return prioritizedLinks.map((link) => new URL(link, pageUrl.origin).href);
  } else {
    console.log("Using Hack Club AI to prioritize links...");
    const response = await fetch("https://ai.hackclub.com/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        messages: [
          {
            role: "user",
            content: `You will be provided URLs from the main page of a website for an organization. Determine which links may contain important information related to the organization. Examples include "/about", "/events", "/blog", "/programs", and "/services". Try to limit the number of links to around 5 links. You do not need to fill 5 links if there are not that many relevant links. Return the links in the following format: ["Link1", "Link2", "Link3"]. Do not return anything else other than the JSON array. \n Here are the links: \n ${urls.join(
              ", "
            )}`,
          },
        ],
        response_format: { type: "json_object" },
      }),
    });
    const data = await response.json();
    console.log("AI response:", data);
    const prioritizedLinks = JSON.parse(data.choices[0].message.content);
    // The AI might return relative paths, so we need to resolve them against the original URL.
    const pageUrl = new URL(originalUrl); // Assuming the first URL is the base
    return prioritizedLinks.map((link) => new URL(link, pageUrl.origin).href);
  }
}

async function makeTwoPersonPodcastScript(
  { name, location, description, url, email, phone, tags },
  useHackClub = false
) {
  const hrefs = await getAnchorHrefs(url);
  console.log(`Found ${hrefs.length} links on the page.`);
  console.log("", hrefs.slice(0, 5).join("\n")); // Log first 5 links for debugging

  const bodyTexts = url
    ? await Promise.all(
        [url, ...(await getPriorityLinks(url, hrefs))].map(async (link) => {
          return { body: await getBodyText(link),
            url: link };
        })
      )
    : [];

  const prompt =
    `You are an expert script writer. Create a script for an audio overview of the organization "${name}" located in ${location}. The script should be informative and conversational. Do not introduce the script with a title. The audience is primarily low vision or blind people. Appropriately use the following details:\n\n` +
    `Description: ${description}\n` +
    `Website: ${url}\n` +
    `Email: ${email}\n` +
    `Phone: ${phone}\n` +
    `Tags: ${tags.join(", ")}\n\n` +
    `Website Body Texts: \n${bodyTexts.map((text) => text.url + "\n" + text.body).join("\n\n")}\n\n` +
    "If applicable, give a list and description of the services and the events that the organization offers. Do not sound like an advertisement, and do not mention one off events. Only mention regularly held events (i.e. Book Clubs or Meetings). If there are no events or meetings, do not mention them and skip over them.\n" +
    `The script should be approximately 5 minutes long when read aloud. You may go up to 7 minutes.` +
    `Do not use any offensive terms, such as 'blind' or 'visually impaired'. Instead, use terms like 'low vision' or 'people with low vision' or 'people who are blind'.\n` +
    `\n\nThe script will be read by 2 alternating speakers. Structure the script so that each paragraph represents a block of text to be read by one speaker before switching to the other. Ensure paragraphs are separated by a double newline (\\n\\n). Do not label the speakers (e.g., "Host 1:", "Speaker 2:").`;
  if (!useHackClub) {
    const client = new GoogleGenAI({
      vertexai: true,
      project: process.env.GOOGLE_PROJECT_ID,
      location: process.env.GOOGLE_LOCATION || "us-central1",
      credentials: {
        client_email: process.env.GOOGLE_CLIENT_EMAIL,
        private_key: process.env.GOOGLE_PRIVATE_KEY.replace(/\\n/g, "\n"),
      },
    });

    const response = await client.models.generateContent({
      model: "gemini-2.0-flash-lite",
      contents: [
        {
          role: "user",
          text: prompt,
        },
      ],
    });

    return response.text;
  } else {
    const response = await fetch("https://ai.hackclub.com/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        messages: [
          {
            role: "user",
            content: prompt,
          },
        ],
      }),
    });

    const data = await response.json();
    return data.choices[0].message.content;
  }
}

// async function makeSinglePersonPodcastScript(
//   { name, location, description, url, email, phone, tags },
//   useHackClub = false
// ) {
//   const hrefs = await getAnchorHrefs(url);
//   console.log(`Found ${hrefs.length} links on the page.`);
//   console.log("", hrefs.slice(0, 5).join("\n")); // Log first 5 links for debugging

//   const bodyTexts = url
//     ? await Promise.all(
//         [url, ...(await getPriorityLinks(url, hrefs))].map(async (link) => {
//           return await getBodyText(link);
//         })
//       )
//     : [];

//   const prompt =
//     `You are an expert script writer. Create a script for an audio overview of the organization "${name}" located in ${location}. The script should be informative. Do not introduce the script with a title. The audience is made up of mostly low vision or blind people. Appropriately use the following details:\n\n` +
//     `Description: ${description}\n` +
//     `Website: ${url}\n` +
//     `Email: ${email}\n` +
//     `Phone: ${phone}\n` +
//     `Tags: ${tags.join(", ")}\n\n` +
//     `Website Body Texts: ${bodyTexts.join("\n\n")}\n\n` +
//     "If applicable, give a list and description of the services and the events that the organization offers (Make sure that the events are regularly held). \n" +
//     `The script should be approximately 5 minutes long when read aloud. You may go up to 7 minutes.\n\n` +
//     `The script will be read by one speaker. Structure the script so that each paragraph represents a different topic. Ensure paragraphs are separated by a double newline (\\n\\n). Do not label the speakers (e.g., "Host 1:", "Speaker 2:").`;
//   if (!useHackClub) {
//     const client = new GoogleGenAI({
//       vertexai: true,
//       project: process.env.GOOGLE_PROJECT_ID,
//       location: process.env.GOOGLE_LOCATION || "us-central1",
//       credentials: {
//         client_email: process.env.GOOGLE_CLIENT_EMAIL,
//         private_key: process.env.GOOGLE_PRIVATE_KEY.replace(/\\n/g, "\n"),
//       },
//     });

//     const response = await client.models.generateContent({
//       model: "gemini-2.0-flash-lite",
//       contents: [
//         {
//           role: "user",
//           text: prompt,
//         },
//       ],
//     });

//     return response.text;
//   } else {
//     const response = await fetch("https://ai.hackclub.com/chat/completions", {
//       method: "POST",
//       headers: {
//         "Content-Type": "application/json",
//       },
//       body: JSON.stringify({
//         messages: [
//           {
//             role: "user",
//             content: prompt,
//           },
//         ],
//       }),
//     });

//     const data = await response.json();
//     return data.choices[0].message.content;
//   }
// }

/**
 * Currently, there are a few ways of generating the audio:
 * 1. Using Standard, Neural2, or Studio One Speaker to separately generate audio for each speaker and then splice them together.
 * 2. Using Chirp3 but with only one voice (SSML, which allows for timestamping, is not supported yet).
 * There is a feature called Studio: Two Speakers, which would allow for much easier two speaker generation, but it is experimental and you need to request access to it.
 */

async function createTwoPersonPodcastAudio(
  orgName,
  script,
  outputFile,
  // manuallyUseChirp3 = true
) {
  // Creates a client
  // if (!manuallyUseChirp3) {
  //   const client = new textToSpeech.TextToSpeechClient({
  //     credentials: {
  //       client_email: process.env.GOOGLE_CLIENT_EMAIL,
  //       private_key: process.env.GOOGLE_PRIVATE_KEY.replace(/\\n/g, "\n"),
  //     },
  //     projectId: process.env.GOOGLE_PROJECT_ID,
  //   });

  //   const speakers = [
  //     "en-US-Studio-O",
  //     "en-US-Studio-Q",
  //     "en-US-Neural2-A",
  //     "en-US-Neural2-C",
  //     "en-US-Neural2-D",
  //     "en-US-Neural2-E",
  //     "en-US-Neural2-F",
  //     "en-US-Neural2-G",
  //     "en-US-Neural2-H",
  //     "en-US-Neural2-I",
  //     "en-US-Neural2-J",
  //     "en-US-Standard-A",
  //     "en-US-Standard-B",
  //     "en-US-Standard-C",
  //     "en-US-Standard-D",
  //     "en-US-Standard-E",
  //     "en-US-Standard-F",
  //     "en-US-Standard-G",
  //     "en-US-Standard-H",
  //     "en-US-Standard-I",
  //     "en-US-Standard-J",
  //   ]
  //     .sort(() => 0.5 - Math.random())
  //     .slice(0, 2);

  //   // Split paragraphs alternately between two speakers
  //   const paragraphs = script.split("\n\n").filter((p) => p.trim().length > 0);

  //   const speaker1Parts = [];
  //   const speaker2Parts = [];

  //   paragraphs.forEach((paragraph, index) => {
  //     // Escape special XML characters

  //     if (index % 2 === 0) {
  //       speaker1Parts.push(paragraph);
  //     } else {
  //       speaker2Parts.push(paragraph);
  //     }
  //   });

  //   // Create SSML for each speaker
  //   const speaker1SSML = `<speak>
  // <voice name="${speakers[0]}">
  // <mark name="speaker1-0" />
  // ${speaker1Parts
  //   .map(
  //     (part, index) =>
  //       `${part}${
  //         index < speaker1Parts.length - 1
  //           ? `<break time="1s"/><mark name="speaker1-${index + 1}" />`
  //           : ""
  //       }`
  //   )
  //   .join("")}</voice></speak>`;
  //   const speaker2SSML = `<speak>
  // <voice name="${speakers[1]}">
  // <mark name="speaker2-0" />
  // ${speaker2Parts
  //   .map(
  //     (part, index) =>
  //       `${part}${
  //         index < speaker2Parts.length - 1
  //           ? `<break time="1s"/><mark name="speaker2-${index + 1}" />`
  //           : ""
  //       }`
  //   )
  //   .join("")}</voice></speak>`;

  //   console.log("Synthesizing speech for speaker 1...");
  //   const request1 = {
  //     input: { ssml: speaker1SSML },
  //     // input: { text: speaker1Parts.join("\n\n") },
  //     voice: { languageCode: "en-US", name: speakers[0] },
  //     audioConfig: { audioEncoding: "MP3" },
  //     enableTimePointing: ["SSML_MARK"],
  //   };
  //   const [response1] = await client.synthesizeSpeech(request1);

  //   console.log("Synthesizing speech for speaker 2...");
  //   const request2 = {
  //     input: { ssml: speaker2SSML },
  //     voice: { languageCode: "en-US", name: speakers[1] },
  //     audioConfig: { audioEncoding: "MP3" },
  //     enableTimePointing: ["SSML_MARK"],
  //   };
  //   const [response2] = await client.synthesizeSpeech(request2);

  //   // Create a folder called temp/sanitizeFileName(orgName) if it does not exist
  //   const tempFolder = `temp/${sanitizeFileName(orgName)}`;
  //   if (!fs.existsSync(tempFolder)) {
  //     fs.mkdirSync(tempFolder, { recursive: true });
  //   }

  //   fs.writeFileSync(
  //     `${tempFolder}/speaker1.json`,
  //     JSON.stringify(response1),
  //     "binary"
  //   );
  //   fs.writeFileSync(
  //     `${tempFolder}/speaker2.json`,
  //     JSON.stringify(response2),
  //     "binary"
  //   );

  //   // Parse the responses to get audio data and timestamps
  //   const speaker1Data = JSON.parse(
  //     fs.readFileSync(`${tempFolder}/speaker1.json`, "utf-8")
  //   );
  //   const speaker2Data = JSON.parse(
  //     fs.readFileSync(`${tempFolder}/speaker2.json`, "utf-8")
  //   );

  //   // Extract audio content and write to temporary files
  //   const speaker1Audio = Buffer.from(speaker1Data.audioContent, "base64");
  //   const speaker2Audio = Buffer.from(speaker2Data.audioContent, "base64");

  //   fs.writeFileSync(`${tempFolder}/temp_speaker1.mp3`, speaker1Audio);
  //   fs.writeFileSync(`${tempFolder}/temp_speaker2.mp3`, speaker2Audio);

  //   // Get timestamps for both speakers
  //   const speaker1Timestamps = speaker1Data.timepoints || [];
  //   const speaker2Timestamps = speaker2Data.timepoints || [];

  //   // Create alternating segments list for ffmpeg filter
  //   const segments = [];
  //   let speaker1Index = 0;
  //   let speaker2Index = 0;
  //   let currentTime = 0;

  //   // Alternate between speakers based on paragraph order
  //   for (let i = 0; i < paragraphs.length; i++) {
  //     if (i % 2 === 0) {
  //       // Speaker 1 turn
  //       const startTime =
  //         speaker1Index < speaker1Timestamps.length
  //           ? parseFloat(speaker1Timestamps[speaker1Index].timeSeconds)
  //           : 0;
  //       const endTime =
  //         speaker1Index + 1 < speaker1Timestamps.length
  //           ? parseFloat(speaker1Timestamps[speaker1Index + 1].timeSeconds)
  //           : null;

  //       segments.push({
  //         input: 0, // temp_speaker1.mp3
  //         start: startTime,
  //         end: endTime,
  //         outputStart: currentTime,
  //       });

  //       currentTime += endTime ? endTime - startTime : 5; // fallback duration
  //       speaker1Index++;
  //     } else {
  //       // Speaker 2 turn
  //       const startTime =
  //         speaker2Index < speaker2Timestamps.length
  //           ? parseFloat(speaker2Timestamps[speaker2Index].timeSeconds)
  //           : 0;
  //       const endTime =
  //         speaker2Index + 1 < speaker2Timestamps.length
  //           ? parseFloat(speaker2Timestamps[speaker2Index + 1].timeSeconds)
  //           : null;

  //       segments.push({
  //         input: 1, // temp_speaker2.mp3
  //         start: startTime,
  //         end: endTime,
  //         outputStart: currentTime,
  //       });

  //       currentTime += endTime ? endTime - startTime : 5; // fallback duration
  //       speaker2Index++;
  //     }
  //   }

  //   // Build ffmpeg filter complex string
  //   let filterComplex = "";
  //   segments.forEach((segment, index) => {
  //     const endPart = segment.end ? `:end=${segment.end}` : "";
  //     filterComplex += `[${segment.input}]atrim=start=${segment.start}${endPart},asetpts=PTS-STARTPTS[seg${index}];`;
  //   });

  //   // Concatenate all segments
  //   const segmentInputs = segments.map((_, index) => `[seg${index}]`).join("");
  //   filterComplex += `${segmentInputs}concat=n=${segments.length}:v=0:a=1[out]`;

  //   // Execute ffmpeg command
  //   const ffmpegCommand = `ffmpeg -y -i ${tempFolder}/temp_speaker1.mp3 -i ${tempFolder}/temp_speaker2.mp3 -filter_complex "${filterComplex}" -map "[out]" ${outputFile}`;
  //   console.log(ffmpegCommand);
  //   await new Promise((resolve, reject) => {
  //     exec(ffmpegCommand, (error, stdout, stderr) => {
  //       if (error) {
  //         console.error("FFmpeg error:", error);
  //         reject(error);
  //       } else {
  //         console.log(`Audio content written to file: ${outputFile}`);
  //         // Clean up temporary files
  //         fs.unlinkSync("temp_speaker1.mp3");
  //         fs.unlinkSync("temp_speaker2.mp3");
  //         resolve();
  //       }
  //     });
  //   });
  // } else {
    // Send each of the paragraphs to Chirp3, with alternating voices. Then splice them together.
    const paragraphs = script.split("\n\n").filter((p) => p.trim().length > 0);
    const speaker1Parts = [];
    const speaker2Parts = [];

    paragraphs.forEach((paragraph, index) => {
      const escapedParagraph = paragraph
        .replaceAll("\n", " ");
      if (index % 2 === 0) {
        speaker1Parts.push(escapedParagraph.replace(".", "...")); // Add a pause at the end of each paragraph
      } else {
        speaker2Parts.push(escapedParagraph.replace(".", "...")); // Add a pause at the end of each paragraph
      }
    });

    const voices = ["en-US-Chirp3-HD-Sulafat", "en-US-Chirp3-HD-Algenib"].sort(() => 0.5 - Math.random()).slice(0, 2);

    for (let i = 0; i < paragraphs.length; i++) {
      const escapedParagraph = paragraphs[i];
      const voice = voices[i % 2]; // Alternate between two voices
      const request = {
        input: { text: escapedParagraph },
        voice: { languageCode: "en-US", name: voice },
        audioConfig: { audioEncoding: "MP3" },
      };

      // Creates a client
      const client = new textToSpeech.TextToSpeechClient({
        credentials: {
          private_key: process.env.GOOGLE_PRIVATE_KEY.replace(/\\n/g, "\n"),
          client_email: process.env.GOOGLE_CLIENT_EMAIL,
        },
      });

      // Perform the text-to-speech request
      const [response] = await client.synthesizeSpeech(request);

      const tempFile = `temp/${sanitizeFileName(
        orgName
      )}/temp_paragraph_${i}.mp3`;
      if (!fs.existsSync(`temp/${sanitizeFileName(orgName)}`)) {
        fs.mkdirSync(`temp/${sanitizeFileName(orgName)}`, {
          recursive: true,
        });
      }

      fs.writeFileSync(tempFile, await response.audioContent, "binary");
    }

    // Merge all the temporary files into one
    const tempFiles = fs.readdirSync(`temp/${sanitizeFileName(orgName)}`).filter((file) => file.startsWith("temp_paragraph_")).map((file) => `temp/${sanitizeFileName(orgName)}/${file}`).sort((a, b) => {
      const numA = parseInt(a.match(/temp_paragraph_(\d+)\.mp3/)[1], 10);
      const numB = parseInt(b.match(/temp_paragraph_(\d+)\.mp3/)[1], 10);
      return numA - numB;
    });

    const ffmpegCommand = `ffmpeg -y -i "concat:${tempFiles.join("|")}" -acodec copy "${outputFile}"`;
    console.log(ffmpegCommand);
    await new Promise((resolve, reject) => {
      exec(ffmpegCommand, async (error, stdout, stderr) => {
        if (error) {
          console.error("FFmpeg error:", error);
          reject(error);
        } else {
          console.log(`Audio content written to file: ${outputFile}`);
          // Clean up temporary files
          tempFiles.forEach(async (file) => fs.unlinkSync(`${file}`));
          resolve();
        }
      });
    });
  // }
}

if (require.main === module) {
  (async () => {
    const name = "Foundation Fighting Blindness Jacksonville Chapter";
    const location = "Jacksonville, FL";
    const description =
      "The Foundation Fighting Blindness Jacksonville Chapter is a nonprofit organization dedicated to funding research to find treatments and cures for retinal diseases. Their mission is to provide support, information, and hope to those affected by vision loss. They work to raise awareness about the impact of retinal diseases on individuals, families, and society, and to advocate for increased funding for research. The Jacksonville Chapter offers a range of programs and services, including support groups, educational events, and community outreach initiatives. They welcome volunteers and donations to help further their mission.";
    const url =
      "https://www.fightingblindness.org/chapters/jacksonville-chapter";
    const email = null; // No email provided
    const phone = "800-683-5555";
    const tags = ["Advocacy", "Groups", "Lifestyle", "Nonprofit", "Science"];

    const script = await makeTwoPersonPodcastScript({
      name,
      location,
      description,
      url,
      email,
      phone,
      tags,
    });

    console.log("Generated Podcast Script:\n", script);

    const outputFile = "output.mp3";
    await createTwoPersonPodcastAudio(name, script, outputFile);
  })();
}

module.exports = {
  getBodyText,
  getAnchorHrefs,
  getPriorityLinks,
  makeTwoPersonPodcastScript,
  createTwoPersonPodcastAudio,
};
