import { copyFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";

// Adds Crashlytics to the project Bubblewrap made (pnpm android:project runs this after it). The app's Firebase
// file is not kept in git: CI writes it from the GOOGLE_SERVICES_JSON secret, a Mac keeps it in .secrets.
const project = new URL("../../mobile/android/", import.meta.url);
const file = (path: string) => new URL(path, project);

const config = new URL("../../.secrets/google-services.json", import.meta.url);
if (process.env.GOOGLE_SERVICES_JSON) writeFileSync(file("app/google-services.json"), process.env.GOOGLE_SERVICES_JSON);
else if (existsSync(config)) copyFileSync(config, file("app/google-services.json"));
else throw new Error("No google-services.json: set GOOGLE_SERVICES_JSON or put it in .secrets");

const patch = (path: string, anchor: string, added: string) => {
  const text = readFileSync(file(path), "utf8");
  if (text.includes(added)) return;
  if (!text.includes(anchor)) throw new Error(`${path} has no "${anchor}" to add Crashlytics after`);
  writeFileSync(file(path), text.replace(anchor, `${anchor}\n${added}`));
};

patch(
  "build.gradle",
  "classpath 'com.android.tools.build:gradle:8.9.1'",
  "        classpath 'com.google.gms:google-services:4.4.2'\n        classpath 'com.google.firebase:firebase-crashlytics-gradle:3.0.2'",
);
patch(
  "app/build.gradle",
  "id 'com.android.application'",
  "    id 'com.google.gms.google-services'\n    id 'com.google.firebase.crashlytics'",
);
patch(
  "app/build.gradle",
  "implementation 'com.google.androidbrowserhelper:androidbrowserhelper:2.8.0'",
  "    implementation platform('com.google.firebase:firebase-bom:33.7.0')\n    implementation 'com.google.firebase:firebase-crashlytics'",
);
