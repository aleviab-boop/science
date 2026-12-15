# Space PV Research Lab

A local workbench where AI finds source-linked candidate solar-cell properties and a transparent calculator compares their estimated outputs.

## AI simulator workflow

The Simulator has one **Run simulator** action. With Groq or OpenAI configured, it searches for preliminary, source-linked candidate values and the calculator evaluates power, material-use indices and cell-only specific power under shared conditions. Without the key or local server, the same action calculates the bundled illustrative designs, labels them as examples, and shows the calculation trace. Both paths repeat the comparison at 0°C, 25°C and 60°C.

The AI does not run a device-physics solver or derive radiation damage from orbit, shielding or mission duration. Verify every returned value and its test conditions in the linked research. The research papers remain available on the **Research sources** page. The Simulator now shows run progress, adds a plain-language next-iteration note to each conclusion, and lets you search saved runs by run number, candidate, iteration or output. Click **View output** to load a past run.

The calculator does not need an API key. Fresh AI research does, because this separately running website cannot access the ChatGPT session that was used to create it. For Groq, copy `.env.example` to `.env`, add a fresh key after `GROQ_API_KEY=`, keep that file private, start the app with `node server.js`, and open http://localhost:4173. The app uses Groq’s Responses API with its browser-search-capable GPT-OSS model. OpenAI is also supported by changing `AI_PROVIDER` and setting `OPENAI_API_KEY`. The browser does not receive either key. A key pasted into chat should be revoked and replaced before use.

## Comparison page environment presets

The **Solar-cell comparison** page now turns the selected environment into visible, editable screening assumptions:

- LEO: 1 AU and a 35% illustrative eclipse fraction;
- GEO: 1 AU and a 5% eclipse-season example;
- Lunar surface: 1 AU and a 50% equatorial day/night example;
- Deep-space transit: 1.5 AU and 0% eclipse as a demo point;
- Custom: retain user-set distance and eclipse/night values.

Solar irradiance is calculated as `1361 W/m² ÷ AU²`. The calculator reports sunlit EOL power and the simple mission-average value `sunlit EOL × (1 − eclipse/night fraction)`, plus both corresponding cell-only W/kg values. The preset fractions are not mission predictions; change them to values calculated for the actual orbit, trajectory or surface site. The comparison page still does not derive radiation retention from mission duration or environment.

Reference context for the example profiles: [NASA total solar irradiance](https://earth.gsfc.nasa.gov/climate/projects/solar-irradiance/science), [NASA LEO orbit overview](https://www.nasa.gov/learning-resources/for-kids-and-students/what-is-an-orbit/), [NASA GEO eclipse-season explanation](https://www.nasa.gov/solar-system/eclipse-season-starts-for-nasas-sdo/), and [NASA lunar day/night overview](https://science.nasa.gov/moon/moonlight/). These sources establish the physical context; the editable preset percentages are still examples rather than orbit/site-specific calculations.

## Mission study

Open **Mission study** in the left navigation. It combines:

- solar flux estimated from distance using `1361 W/m² ÷ AU²`;
- a temperature-adjusted efficiency using a temperature coefficient relative to 25°C;
- illuminated end-of-life power after a radiation-retention factor;
- a simple orbit-average power after applying the eclipse fraction;
- cell-only W/kg and a local, exportable CSV run history.
- rule-based next-iteration prompts that identify source checks and propose a controlled one-factor follow-up. These are transparent workflow suggestions, not AI-generated material discoveries.

The built-in radiation response curve is for the **CTJ30-80 III–V cell under 1 MeV electron irradiation** in the cited paper. It interpolates between the paper's measured fluence points and refuses to extrapolate beyond them. It will also refuse to apply this curve to proton, mixed-particle, or non-1 MeV inputs. This response curve is not transferable to perovskite or other cell architectures.

To make a mission scenario, run an external orbit/radiation workflow such as [ESA SPENVIS](https://spenvis.ssa-swe.eu/) for the full mission duration and shield configuration. Enter the resulting **mission-total fluence at the cell behind the shield**. The local app records orbit, duration and shield thickness, but those inputs do not themselves calculate particle spectra or shielding transport. The imported result must match the response curve's particle type, energy, cell architecture and measurement conditions. The simple temperature coefficient is an operating-temperature adjustment, not a thermal-cycle lifetime model. Eclipses affect orbit-average available power, while the illuminated EOL number remains peak output.

The mission page currently does not combine multiple particle species or calculate proton, UV, atomic-oxygen, thermal-cycle or displacement-damage effects. A genuine mission prediction needs a mission radiation model, a validated cell-specific degradation response, and experimental/device-model validation.

Node.js 18 or newer is required. The app uses Node's built-in modules; no npm install is needed. Groq or OpenAI API usage and account limits are separate from ChatGPT access.

## Scientific boundaries

The AI research sweep returns source-linked candidate estimates that require human source verification. The mission page is a bounded screening calculator: it can use an imported, matching exposure and response curve, but it does not calculate a mission's radiation spectra or shield transport. Neither page is a validated solar-cell digital twin or flight-qualification tool. AI-derived values and heuristic candidate rankings are exploratory aids, not research findings.

The local AI endpoint accepts an empty request and makes a fixed research query; it does not upload experiment data.
