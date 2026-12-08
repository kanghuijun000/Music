#!/usr/bin/env python3
"""Japanese lyric visual audit: capture real PWA rows and diagnostic snapshots."""
import argparse, json, re, time, zipfile
from datetime import datetime, timezone
from pathlib import Path
from urllib.request import Request, urlopen
from urllib.parse import urlencode
from playwright.sync_api import sync_playwright

ROOT=Path(__file__).resolve().parents[1]
OUT=ROOT/"japanese-lyrics-audit"
APP="https://kanghuijun000.github.io/Music/?qa=1&qa_version=japanese-audit-1"

def resolve(query):
    req=Request("https://www.youtube.com/results?"+urlencode({"search_query":query}),headers={"User-Agent":"Mozilla/5.0"})
    with urlopen(req,timeout=25) as r: html=r.read(8_000_000).decode("utf-8","replace")
    m=re.search(r'"videoRenderer":\s*\{\s*"videoId":\s*"([A-Za-z0-9_-]{11})"',html)
    if not m: raise RuntimeError("No YouTube result for "+query)
    return m.group(1)

def main():
    ap=argparse.ArgumentParser()
    ap.add_argument("--app-url",default=APP)
    ap.add_argument("--query",default="back number ヒロイン")
    ap.add_argument("--video-id",default="")
    ap.add_argument("--song-title",default="ヒロイン")
    ap.add_argument("--artist",default="back number")
    ap.add_argument("--seconds",type=int,default=75)
    a=ap.parse_args()
    if not 20<=a.seconds<=180: raise SystemExit("seconds must be 20..180")
    vid=a.video_id.strip() or resolve(a.query)
    if not re.fullmatch(r"[A-Za-z0-9_-]{11}",vid): raise SystemExit("Invalid video ID")
    if OUT.exists():
        import shutil; shutil.rmtree(OUT)
    OUT.mkdir()
    report={"created_at":datetime.now(timezone.utc).isoformat(),"app_url":a.app_url,"query":a.query,"song_title":a.song_title,"artist":a.artist,"video_id":vid,
      "scope":"Japanese retrieval, Korean pronunciation, rendered three-row UI; not vocal-sync verification",
      "samples":[],"screenshots":[],"browser_errors":[],"request_failures":[]}
    try:
      with sync_playwright() as p:
        browser=p.chromium.launch(headless=False,args=["--no-sandbox","--disable-dev-shm-usage","--autoplay-policy=no-user-gesture-required"])
        page=browser.new_page(viewport={"width":1440,"height":1000},service_workers="block")
        page.on("pageerror",lambda e:report["browser_errors"].append(str(e)[:400]))
        page.on("console",lambda m:report["browser_errors"].append("console."+m.type+": "+m.text[:350]) if m.type=="error" else None)
        page.on("requestfailed",lambda r:report["request_failures"].append({"url":r.url[:220],"failure":str(r.failure or "")[:160]}) if any(x in r.url for x in ("kuromoji","lrclib","youtube")) else None)
        page.goto(a.app_url,wait_until="domcontentloaded",timeout=60000)
        until=time.monotonic()+75
        while time.monotonic()<until and not page.evaluate("() => Boolean(window.__musicQa?.setVideo)"): time.sleep(.25)
        if not page.evaluate("() => Boolean(window.__musicQa?.setVideo)"): raise TimeoutError("Music QA bridge unavailable")
        player_deadline=time.monotonic()+60
        while time.monotonic()<player_deadline and not page.evaluate("() => Boolean(window.__musicQa?.snapshot().playerReady)"):
          time.sleep(.25)
        if not page.evaluate("() => Boolean(window.__musicQa?.snapshot().playerReady)"):
          raise TimeoutError("YouTube player did not become ready before the test video was selected")
        v={"id":vid,"title":a.song_title,"channelTitle":a.artist+" - Topic","description":a.song_title+" · "+a.artist,"duration":0,"thumbnail":f"https://i.ytimg.com/vi/{vid}/hqdefault.jpg"}
        page.evaluate("(v)=>window.__musicQa.setVideo(v)",v)
        # Wait for lyric retrieval, not for YouTube audio autoplay. The QA clock below
        # advances the real lyric renderer through known timestamps deterministically.
        until=time.monotonic()+a.seconds
        while time.monotonic()<until:
          snap=page.evaluate("()=>window.__musicQa.snapshot()")
          if len(snap.get("lines",[]))>=3 and not snap.get("lyricsLoading"): break
          time.sleep(.25)
        if len(snap.get("lines",[]))<3: raise TimeoutError("Japanese synced lyrics did not load")
        pronunciation_audit=page.evaluate("()=>window.__musicQa.auditAllJapanesePronunciations()")
        report["full_track_pronunciation_audit"]=pronunciation_audit
        timeline=[x["time"] for x in snap["lines"]]
        n=0
        for seconds in timeline:
          page.evaluate("(t)=>window.__musicQa.setTimelineTime(t)",seconds)
          pronunciation_wait=page.evaluate("()=>window.__musicQa.waitForPronunciations(110000)")
          snap=page.evaluate("()=>window.__musicQa.snapshot()")
          loc=page.locator("#lyricsView .lyric-line"); dom=[]
          for i in range(loc.count()):
            row=loc.nth(i); pron=row.locator(".lyric-pronunciation")
            dom.append({"text":row.inner_text(),"class":row.get_attribute("class") or "",
              "source":row.get_attribute("data-lyric-source") or "",
              "has_pronunciation":pron.count()>0,"pronunciation":pron.inner_text() if pron.count() else ""})
          snap["dom_rows"]=dom
          snap["pronunciation_wait"]=pronunciation_wait
          n+=1; snap["sample_number"]=n; snap["captured_at"]=datetime.now(timezone.utc).isoformat()
          report["samples"].append(snap)
          name=f"screen-{n:03d}.png"
          try:
            panel=page.locator("#lyricsView")
            if panel.count() and panel.is_visible(): panel.screenshot(path=str(OUT/name),timeout=10000)
            else: page.screenshot(path=str(OUT/name),full_page=True,timeout=10000)
            if n<=5 or n==len(timeline):
              report["screenshots"].append(name)
            else:
              (OUT/name).unlink(missing_ok=True)
          except Exception as e: snap["screenshot_error"]=str(e)[:200]
        final=page.evaluate("()=>window.__musicQa.snapshot()")
        report["final_snapshot"]=final
        report["sample_count"]=n
        report["japanese_original_line_count"]=final.get("japaneseOriginalLineCount",0)
        report["japanese_pronunciation_line_count"]=final.get("japanesePronunciationLineCount",0)
        browser.close()
    except Exception as e: report["fatal_error"]=f"{type(e).__name__}: {e}"
    lines=(report.get("final_snapshot") or {}).get("lines",[])
    jp=lambda s:bool(re.search(r"[ぁ-ゖァ-ヺー一-龯々〆ヵヶ]",s or ""))
    report["japanese_timed_lines"]=[x for x in lines if jp(x.get("text",""))]
    ss=report["samples"]
    report["checks"]={
      "japanese_lyrics_extracted":len(report["japanese_timed_lines"])>=3,
      "all_timed_japanese_lines_have_pronunciation":bool(report.get("full_track_pronunciation_audit")) and
        report["full_track_pronunciation_audit"].get("total",0)>0 and
        report["full_track_pronunciation_audit"].get("unresolved",1)==0,
      "no_detached_korean_jamo":bool(report.get("full_track_pronunciation_audit")) and
        report["full_track_pronunciation_audit"].get("detachedJamo",1)==0,
      "no_japanese_script_in_pronunciation":bool(report.get("full_track_pronunciation_audit")) and
        report["full_track_pronunciation_audit"].get("remainingJapaneseScript",1)==0,
      "korean_pronunciation_present":report.get("japanese_pronunciation_line_count",0)>0,
      "one_current_highlight":bool(ss) and all(x.get("currentRenderedLineCount")==1 for x in ss),
      "three_row_window":bool(ss) and all(x.get("renderedLineCount")==3 for x in ss),
      "previous_next_rows":bool(ss) and all(len(x.get("dom_rows",[]))==3 for x in ss),
      "all_visible_japanese_rows_have_pronunciation":bool(ss) and all(
        all(row.get("has_pronunciation") for row in x.get("dom_rows",[]) if jp(row.get("source","")))
        and any(jp(row.get("source","")) for row in x.get("dom_rows",[]))
        for x in ss),
      "all_visible_pronunciations_have_no_unconverted_kanji":bool(ss) and all(
        not re.search(r"[\u2E80-\u2EFF\u2F00-\u2FDF\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF]",row.get("pronunciation",""))
        for x in ss for row in x.get("dom_rows",[]) if row.get("has_pronunciation")),
      "futari_compound_pronunciation":all(
        "후타리" in row.get("pronunciation","")
        for x in ss for row in x.get("dom_rows",[])
        if "二人" in row.get("source","") or "⼆⼈" in row.get("source","")),
      "ima_context_reading":all(
        "이마토나리" in row.get("pronunciation","")
        for x in ss for row in x.get("dom_rows",[]) if "今隣" in row.get("source","")),
      "mail_long_vowel_reading":all(
        "메에루" in row.get("pronunciation","")
        for x in ss for row in x.get("dom_rows",[]) if "メール" in row.get("source",""))}
    report["limitations"]=["QA uses a virtual lyric clock; it verifies rendering and highlighting, not real audio synchronization.","CI captures deployed PWA, not Android device."]
    (OUT/"report.json").write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding="utf-8")
    (OUT/"README.txt").write_text("Open report.json and screen-*.png. This audit checks lyric retrieval/pronunciation/rendering, not vocal synchronization.\n",encoding="utf-8")
    with zipfile.ZipFile(ROOT/"japanese-lyrics-audit.zip","w",zipfile.ZIP_DEFLATED) as z:
      for f in OUT.rglob("*"):
        if f.is_file(): z.write(f,f.relative_to(ROOT))
    print(json.dumps({"video_id":vid,"checks":report["checks"],"samples":n,"screenshots":len(report["screenshots"]),"fatal_error":report.get("fatal_error")},ensure_ascii=False,indent=2))
    failed_checks=[name for name,passed in report["checks"].items() if not passed]
    print(json.dumps({"failed_checks":failed_checks},ensure_ascii=False))
    return 1 if report.get("fatal_error") or failed_checks else 0
if __name__=="__main__": raise SystemExit(main())
