// The public home page: what drgn voice is, with the desktop download first.

import { Button, Menu } from "@mantine/core";
import {
  IconAppWindow,
  IconArrowRight,
  IconBrandApple,
  IconBrandDebian,
  IconBrandFedora,
  IconBrandGithub,
  IconBrandLinux,
  IconBrandWindows,
  IconBrowser,
  IconCamera,
  IconCheck,
  IconChevronDown,
  IconDeviceDesktop,
  IconDownload,
  IconHash,
  IconHeadphones,
  IconKeyboard,
  IconMicrophone,
  IconPhoneOff,
  IconScreenShare,
  IconSettings,
  IconVideo,
  IconWaveSine,
} from "@tabler/icons-react";
import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { ColorSchemeToggle } from "../../components/ColorSchemeToggle";
import { LanguageToggle } from "../../components/LanguageToggle";
import { DragonMark, Logo } from "../../components/Logo";
import { useT } from "../../i18n";
import type { Messages } from "../../i18n/en";
import {
  API_REPO,
  detectPlatform,
  downloadUrl,
  releasesUrl,
  REPO,
  repoUrl,
  useLatestRelease,
  type Platform,
} from "./releases";

const platformIcon: Record<Platform, ReactNode> = {
  windows: <IconBrandWindows size={18} stroke={1.75} />,
  macArm: <IconBrandApple size={18} stroke={1.75} />,
  macIntel: <IconBrandApple size={18} stroke={1.75} />,
  deb: <IconBrandDebian size={18} stroke={1.75} />,
  rpm: <IconBrandFedora size={18} stroke={1.75} />,
  arch: <IconBrandLinux size={18} stroke={1.75} />,
};

const featureIcons = [
  <IconMicrophone key="voice" size={20} stroke={1.75} />,
  <IconWaveSine key="noise" size={20} stroke={1.75} />,
  <IconScreenShare key="screen" size={20} stroke={1.75} />,
  <IconCamera key="camera" size={20} stroke={1.75} />,
  <IconKeyboard key="ptt" size={20} stroke={1.75} />,
  <IconHash key="code" size={20} stroke={1.75} />,
];

const platforms: Platform[] = [
  "windows",
  "macArm",
  "macIntel",
  "deb",
  "rpm",
  "arch",
];
const YEAR = new Date().getFullYear();

const reducedMotion = () =>
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Inline style that staggers an animation or transition (see global.css). */
const delay = (ms: number) => ({ "--delay": `${ms}ms` }) as CSSProperties;

/** Counts 0, 1, … count-1 and around again, one step per interval. */
function useCycle(count: number, interval: number) {
  const [index, setIndex] = useState(0);
  useEffect(() => {
    if (reducedMotion()) return;
    const timer = setInterval(() => setIndex((i) => (i + 1) % count), interval);
    return () => clearInterval(timer);
  }, [count, interval]);
  return index;
}

/** Rises into place the first time it scrolls into view. */
function Reveal({
  children,
  className = "",
  wait = 0,
}: {
  children: ReactNode;
  className?: string;
  wait?: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        setShown(true);
        observer.disconnect();
      },
      { rootMargin: "0px 0px -8% 0px" },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return (
    <div
      ref={ref}
      className={`home-reveal ${className}`}
      data-shown={shown || undefined}
      style={delay(wait)}
    >
      {children}
    </div>
  );
}

function Header({ T }: { T: Messages }) {
  return (
    <header className="sticky top-0 z-30 border-b border-line bg-app/80 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-6xl items-center gap-6 px-5 sm:px-8">
        <a href="/" aria-label="drgn voice">
          <Logo />
        </a>
        <nav className="hidden items-center gap-5 text-sm text-dim md:flex">
          <a href="#features" className="transition-colors hover:text-fg">
            {T.home.nav.features}
          </a>
          <a href="#apps" className="transition-colors hover:text-fg">
            {T.home.nav.apps}
          </a>
          <a href="#how" className="transition-colors hover:text-fg">
            {T.home.nav.how}
          </a>
          <a
            href={repoUrl(REPO)}
            target="_blank"
            rel="noreferrer"
            className="transition-colors hover:text-fg"
          >
            {T.home.nav.github}
          </a>
        </nav>
        <div className="ml-auto flex items-center gap-1">
          <LanguageToggle />
          <ColorSchemeToggle />
          <Button
            component="a"
            href="/app"
            size="sm"
            ml="xs"
            rightSection={<IconArrowRight size={16} />}
          >
            {T.home.openApp}
          </Button>
        </div>
      </div>
    </header>
  );
}

/** Download for this computer, with every other platform in a menu. */
function DownloadBlock({ T }: { T: Messages }) {
  const detected = detectPlatform();
  const primary = detected ?? "windows";
  const release = useLatestRelease();
  const others = platforms.filter((p) => p !== primary);

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          component="a"
          href={downloadUrl(primary)}
          size="lg"
          leftSection={<IconDownload size={20} stroke={1.9} />}
          rightSection={platformIcon[primary]}
          className="shadow-lg shadow-teal-700/25 transition-transform duration-200 hover:-translate-y-0.5"
        >
          {T.home.downloadFor(T.home.platforms[primary])}
        </Button>
        <Menu position="bottom-start" width={260}>
          <Menu.Target>
            <Button
              size="lg"
              variant="default"
              rightSection={<IconChevronDown size={16} />}
            >
              {T.home.otherPlatforms}
            </Button>
          </Menu.Target>
          <Menu.Dropdown>
            {others.map((p) => (
              <Menu.Item
                key={p}
                component="a"
                href={downloadUrl(p)}
                leftSection={platformIcon[p]}
              >
                {T.home.platforms[p]}
              </Menu.Item>
            ))}
            <Menu.Divider />
            <Menu.Item
              component="a"
              href={releasesUrl}
              target="_blank"
              rel="noreferrer"
              leftSection={<IconBrandGithub size={18} stroke={1.75} />}
            >
              {T.home.allReleases}
            </Menu.Item>
          </Menu.Dropdown>
        </Menu>
      </div>
      <p className="mt-3 text-sm text-dim">
        {release.state === "loading" && T.home.checkingRelease}
        {release.state === "ready" && (
          <a
            href={release.url}
            target="_blank"
            rel="noreferrer"
            className="font-medium text-teal-700 hover:underline dark:text-teal-400"
          >
            {T.home.latest(release.version)}
          </a>
        )}
        {release.state === "none" && (
          <a
            href={releasesUrl}
            target="_blank"
            rel="noreferrer"
            className="font-medium text-teal-700 hover:underline dark:text-teal-400"
          >
            {T.home.noRelease}
          </a>
        )}
        <span className="mx-1.5 opacity-50">·</span>
        <a href="/app" className="hover:text-fg hover:underline">
          {T.home.orBrowser}
        </a>
      </p>
    </div>
  );
}

/** A preview of a room, drawn with the app's own surfaces; people take turns talking. */
function AppMock({ T }: { T: Messages }) {
  const people = [
    { name: "Linh", hue: "bg-violet-500" },
    { name: "Minh", hue: "bg-sky-500" },
    { name: T.home.mock.you, hue: "bg-teal-600" },
  ];
  const speaker = useCycle(people.length, 2400);
  return (
    <div className="home-rise relative" style={delay(250)} aria-hidden>
      <div className="home-drift absolute -inset-6 -z-10 rounded-[2rem] bg-gradient-to-br from-teal-500/25 via-transparent to-sky-500/20 blur-2xl" />
      <div className="home-float overflow-hidden rounded-2xl border border-line bg-panel shadow-2xl shadow-black/10 dark:shadow-black/40">
        <div className="flex h-11 items-center gap-2 border-b border-line px-4 text-sm">
          <span className="flex gap-1.5">
            <span className="size-2.5 rounded-full bg-red-400/70" />
            <span className="size-2.5 rounded-full bg-amber-400/70" />
            <span className="size-2.5 rounded-full bg-teal-400/70" />
          </span>
          <span className="ml-2 truncate font-semibold">
            {T.home.mock.room}
          </span>
          <span className="ml-auto rounded-md bg-hover px-2 py-0.5 font-mono text-xs font-medium tracking-wide">
            aB3xY9
          </span>
        </div>
        <div className="flex flex-col gap-2 p-3">
          <div className="relative aspect-video overflow-hidden rounded-xl bg-gradient-to-br from-slate-800 via-slate-900 to-teal-950">
            <div className="absolute inset-x-[12%] top-[18%] bottom-[22%] overflow-hidden rounded-lg border border-white/10 bg-white/5">
              <div className="flex h-5 items-center gap-1 border-b border-white/10 px-2">
                <span className="h-1.5 w-10 rounded-full bg-white/20" />
                <span className="h-1.5 w-6 rounded-full bg-white/10" />
              </div>
              <div className="grid grid-cols-3 gap-2 p-3">
                <span className="home-type col-span-2 h-2 rounded-full bg-teal-300/40" />
                <span
                  className="home-type h-2 rounded-full bg-white/15"
                  style={delay(400)}
                />
                <span
                  className="home-type h-2 rounded-full bg-white/15"
                  style={delay(900)}
                />
                <span
                  className="home-type col-span-2 h-2 rounded-full bg-sky-300/30"
                  style={delay(1300)}
                />
                <span
                  className="home-type col-span-3 h-2 rounded-full bg-white/10"
                  style={delay(1800)}
                />
              </div>
              {/* A soft highlight passing over the shared screen. */}
              <span className="home-sweep pointer-events-none absolute inset-y-0 left-0 w-1/3 bg-gradient-to-r from-transparent via-white/[0.07] to-transparent" />
            </div>
            <span className="absolute top-2 left-2 rounded-lg bg-black/55 px-2 py-0.5 text-[10px] font-medium text-white tabular-nums">
              2560×1440 · 60 fps · AV1 · GPU
            </span>
            <span className="absolute bottom-2 left-2 flex items-center gap-1.5 rounded-lg bg-black/55 px-2 py-1 text-[11px] font-medium text-white">
              <span className="relative flex size-2">
                <span className="absolute inline-flex size-full animate-ping rounded-full bg-red-500 opacity-75 motion-reduce:hidden" />
                <span className="relative inline-flex size-2 rounded-full bg-red-500" />
              </span>
              Linh {T.home.mock.sharing}
            </span>
          </div>
          <div className="grid grid-cols-3 gap-2">
            {people.map((p, i) => {
              const speaking = i === speaker;
              return (
                <div
                  key={p.name}
                  className={`relative flex aspect-video items-center justify-center rounded-xl bg-tile ring-2 ring-inset transition-shadow duration-300 ${speaking ? "ring-teal-500" : "ring-transparent"}`}
                >
                  <span
                    className={`flex size-9 items-center justify-center rounded-full text-sm font-semibold text-white ${p.hue} ${speaking ? "home-ring" : ""}`}
                  >
                    {p.name[0]}
                  </span>
                  {speaking && (
                    <span className="absolute right-2 bottom-2 flex h-3 items-end gap-[2px]">
                      {[0, 1, 2].map((bar) => (
                        <span
                          key={bar}
                          className="h-3 w-[3px] origin-bottom animate-[voice-bars_0.9s_ease-in-out_infinite] rounded-full bg-teal-500 motion-reduce:animate-none"
                          style={{ animationDelay: `${bar * 150}ms` }}
                        />
                      ))}
                    </span>
                  )}
                </div>
              );
            })}
          </div>
          <div className="mx-auto mt-1 flex items-center gap-1 rounded-xl border border-line bg-raised p-1 shadow-sm">
            {[
              IconMicrophone,
              IconHeadphones,
              IconVideo,
              IconScreenShare,
              IconSettings,
            ].map((Icon, i) => (
              <span
                key={i}
                className={`flex size-8 items-center justify-center rounded-md ${i === 3 ? "bg-teal-500/15 text-teal-700 dark:text-teal-400" : "text-dim"}`}
              >
                <Icon size={17} stroke={1.75} />
              </span>
            ))}
            <span className="flex size-8 items-center justify-center rounded-md bg-red-600 text-white">
              <IconPhoneOff size={17} stroke={1.75} />
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

function SectionTitle({ title, text }: { title: string; text: string }) {
  return (
    <Reveal className="mx-auto max-w-2xl text-center">
      <h2 className="text-3xl font-semibold tracking-tight">{title}</h2>
      <p className="mt-3 text-dim">{text}</p>
    </Reveal>
  );
}

function Point({ children }: { children: ReactNode }) {
  return (
    <li className="flex gap-2.5 text-sm">
      <IconCheck
        size={18}
        stroke={2}
        className="mt-px shrink-0 text-teal-600 dark:text-teal-400"
      />
      <span>{children}</span>
    </li>
  );
}

export function HomePage() {
  const T = useT();
  const detected = detectPlatform() ?? "windows";

  return (
    <div className="h-full overflow-y-auto scroll-smooth bg-app">
      <Header T={T} />

      <main>
        {/* Hero: the download comes first. */}
        <section className="relative overflow-hidden">
          {/* Two soft lights drifting behind the hero. */}
          <div className="home-drift pointer-events-none absolute -top-32 -left-32 size-[28rem] rounded-full bg-teal-500/10 blur-3xl dark:bg-teal-400/10" />
          <div
            className="home-drift pointer-events-none absolute top-40 right-[-10rem] size-[26rem] rounded-full bg-sky-500/10 blur-3xl dark:bg-sky-400/[0.07]"
            style={{ animationDelay: "-9s" }}
          />
          <DragonMark
            size={520}
            waves={false}
            className="pointer-events-none absolute -top-24 -right-40 hidden text-teal-700/[0.04] lg:block dark:text-teal-300/[0.04]"
          />
          <div className="mx-auto grid max-w-6xl items-center gap-14 px-5 pt-14 pb-20 sm:px-8 lg:grid-cols-[1.05fr_1fr] lg:pt-20">
            <div>
              <span className="home-rise inline-flex items-center gap-1.5 rounded-full border border-teal-600/20 bg-teal-500/10 px-3 py-1 text-xs font-medium text-teal-800 dark:text-teal-300">
                <DragonMark size={14} waves={false} /> {T.home.badge}
              </span>
              <h1
                className="home-rise mt-5 text-4xl leading-[1.1] font-semibold tracking-tight sm:text-5xl"
                style={delay(80)}
              >
                {T.home.title1}
                <br />
                <span className="home-gradient-text bg-gradient-to-r from-teal-700 via-sky-600 to-teal-700 text-4xl dark:from-teal-400 dark:via-sky-400 dark:to-teal-400">
                  {T.home.title2}
                </span>
              </h1>
              <p
                className="home-rise mt-5 max-w-xl text-lg leading-relaxed text-dim"
                style={delay(160)}
              >
                {T.home.subtitle}
              </p>
              <div className="home-rise mt-8" style={delay(240)}>
                <DownloadBlock T={T} />
              </div>
              <p
                className="home-rise mt-6 max-w-xl text-xs text-dim"
                style={delay(320)}
              >
                {T.home.unsigned}
              </p>
            </div>
            <AppMock T={T} />
          </div>
        </section>

        {/* Features */}
        <section
          id="features"
          className="scroll-mt-16 border-t border-line bg-panel py-20"
        >
          <div className="mx-auto max-w-6xl px-5 sm:px-8">
            <SectionTitle
              title={T.home.featuresTitle}
              text={T.home.featuresText}
            />
            <div className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {T.home.features.map((f, i) => (
                <Reveal key={f.title} wait={(i % 3) * 90}>
                  <div className="group h-full rounded-xl border border-line bg-raised p-5 shadow-xs transition duration-300 hover:-translate-y-1 hover:border-teal-500/40 hover:shadow-lg hover:shadow-teal-900/5">
                    <span className="flex size-10 items-center justify-center rounded-lg bg-teal-500/12 text-teal-700 transition-transform duration-300 group-hover:scale-110 group-hover:-rotate-6 dark:text-teal-400">
                      {featureIcons[i]}
                    </span>
                    <h3 className="mt-4 font-semibold">{f.title}</h3>
                    <p className="mt-1.5 text-sm leading-relaxed text-dim">
                      {f.text}
                    </p>
                  </div>
                </Reveal>
              ))}
            </div>
          </div>
        </section>

        {/* Web or desktop */}
        <section id="apps" className="scroll-mt-16 py-20">
          <div className="mx-auto max-w-6xl px-5 sm:px-8">
            <SectionTitle title={T.home.appsTitle} text={T.home.appsText} />
            <div className="mt-12 grid gap-4 lg:grid-cols-2">
              <Reveal className="flex">
                <div className="flex flex-1 flex-col rounded-2xl border border-line bg-raised p-7 transition duration-300 hover:-translate-y-1 hover:shadow-xl hover:shadow-black/5">
                  <span className="flex size-11 items-center justify-center rounded-xl bg-sky-500/12 text-sky-700 dark:text-sky-400">
                    <IconBrowser size={22} stroke={1.75} />
                  </span>
                  <h3 className="mt-5 text-xl font-semibold">
                    {T.home.web.title}
                  </h3>
                  <p className="mt-1.5 text-dim">{T.home.web.text}</p>
                  <ul className="mt-5 flex flex-col gap-2.5">
                    {T.home.web.points.map((p) => (
                      <Point key={p}>{p}</Point>
                    ))}
                  </ul>
                  <div className="mt-auto pt-7">
                    <Button
                      component="a"
                      href="/app"
                      variant="default"
                      rightSection={<IconArrowRight size={16} />}
                    >
                      {T.home.openApp}
                    </Button>
                  </div>
                </div>
              </Reveal>
              <Reveal className="flex" wait={120}>
                <div className="flex flex-1 flex-col rounded-2xl border border-teal-600/30 bg-raised p-7 ring-1 ring-teal-500/10 transition duration-300 hover:-translate-y-1 hover:shadow-xl hover:shadow-teal-900/10">
                  <span className="flex size-11 items-center justify-center rounded-xl bg-teal-500/12 text-teal-700 dark:text-teal-400">
                    <IconDeviceDesktop size={22} stroke={1.75} />
                  </span>
                  <h3 className="mt-5 text-xl font-semibold">
                    {T.home.desktop.title}
                  </h3>
                  <p className="mt-1.5 text-dim">{T.home.desktop.text}</p>
                  <ul className="mt-5 flex flex-col gap-2.5">
                    {T.home.desktop.points.map((p) => (
                      <Point key={p}>{p}</Point>
                    ))}
                  </ul>
                  <div className="mt-auto flex flex-wrap gap-2 pt-7">
                    {platforms.map((p) => (
                      <Button
                        key={p}
                        component="a"
                        href={downloadUrl(p)}
                        variant={p === detected ? "filled" : "default"}
                        size="sm"
                        leftSection={platformIcon[p]}
                      >
                        {T.home.platforms[p]}
                      </Button>
                    ))}
                  </div>
                </div>
              </Reveal>
            </div>
          </div>
        </section>

        {/* How it works */}
        <section
          id="how"
          className="scroll-mt-16 border-t border-line bg-panel py-20"
        >
          <div className="mx-auto max-w-6xl px-5 sm:px-8">
            <SectionTitle title={T.home.howTitle} text={T.home.howText} />
            <ol className="mt-12 grid gap-4 md:grid-cols-3">
              {T.home.steps.map((s, i) => (
                <li key={s.title}>
                  <Reveal
                    wait={i * 120}
                    className="h-full rounded-xl border border-line bg-raised p-6"
                  >
                    <span className="flex size-9 items-center justify-center rounded-full bg-teal-700 text-sm font-semibold text-white dark:bg-teal-600">
                      {i + 1}
                    </span>
                    <h3 className="mt-4 font-semibold">{s.title}</h3>
                    <p className="mt-1.5 text-sm text-dim">{s.text}</p>
                    {i === 1 && (
                      <span className="mt-4 inline-block rounded-md bg-hover px-2.5 py-1 font-mono text-sm font-medium tracking-wider">
                        /app/aB3xY9
                      </span>
                    )}
                  </Reveal>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* Call to action */}
        <section className="py-20">
          <div className="mx-auto max-w-6xl px-5 sm:px-8">
            <Reveal>
              <div className="relative overflow-hidden rounded-3xl bg-teal-900 px-8 py-14 text-center dark:bg-teal-950">
                <div className="home-drift pointer-events-none absolute -top-24 -left-20 size-80 rounded-full bg-teal-400/20 blur-3xl" />
                <div className="home-float pointer-events-none absolute -right-16 -bottom-20">
                  <DragonMark
                    size={360}
                    waves={false}
                    className="text-white/[0.06]"
                  />
                </div>
                <h2 className="relative text-3xl font-semibold tracking-tight text-white">
                  {T.home.ctaTitle}
                </h2>
                <p className="relative mx-auto mt-3 max-w-lg text-teal-100/80">
                  {T.home.ctaText}
                </p>
                <div className="relative mt-8 flex flex-wrap justify-center gap-3">
                  <Button
                    component="a"
                    href={downloadUrl(detected)}
                    size="md"
                    variant="white"
                    color="dark"
                    leftSection={<IconDownload size={18} />}
                  >
                    {T.home.downloadFor(T.home.platforms[detected])}
                  </Button>
                  <Button
                    component="a"
                    href="/app"
                    size="md"
                    variant="outline"
                    color="white"
                    rightSection={<IconAppWindow size={18} stroke={1.75} />}
                    className="border-white/40! text-white!"
                  >
                    {T.home.openApp}
                  </Button>
                </div>
              </div>
            </Reveal>
          </div>
        </section>
      </main>

      <footer className="border-t border-line">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-5 py-8 text-sm text-dim sm:px-8">
          <span className="flex items-center gap-3">
            <Logo size={22} />
            <span>© {YEAR}</span>
          </span>
          <span className="flex flex-wrap items-center gap-4">
            <span>{T.home.footer}:</span>
            <a
              href={repoUrl(REPO)}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 hover:text-fg"
            >
              <IconBrandGithub size={16} /> {T.home.sourceWeb}
            </a>
            <a
              href={repoUrl(API_REPO)}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 hover:text-fg"
            >
              <IconBrandGithub size={16} /> {T.home.sourceApi}
            </a>
          </span>
        </div>
      </footer>
    </div>
  );
}
