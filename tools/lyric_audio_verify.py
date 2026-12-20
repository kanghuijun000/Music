#!/usr/bin/env python3
"""Compare the live Music app's rendered lyric source with transient player audio."""
from __future__ import annotations
import array, difflib, hashlib, json, math, re, sys, urllib.parse, urllib.request, wave
from pathlib import Path

def clean_video_suffix(value):
    text=str(value or "").strip()
    # Remove presentation labels only at the end; keep genuine song-version
    # labels such as remix/live/cover intact for identity matching.
    suffix=r"(?:official\s*)?(?:music\s*video|m\s*/\s*v|mv|performance\s+video|official\s+audio|audio|lyrics?|가사)"
    previous=None
    while text and text!=previous:
        previous=text
        text=re.sub(r"\s*[-|｜/ㅣ]?\s*"+suffix+r"\s*$","",text,flags=re.I).strip()
        text=re.sub(r"\s*[|｜/ㅣ]\s*(?:가사|lyrics?).*$","",text,flags=re.I).strip()
    return text

def norm(value):
    text=str(value or "").lower()
    text=re.sub(r"\[[^\]]*\]|\([^)]*\)", " ", text)
    text=re.sub(r"\b(official|music video|lyrics?|audio|video|visuali[sz]er|mv|topic|4k|hd|remaster(?:ed)?|live|performance|vevo)\b", " ", text, flags=re.I)
    text=re.sub(r"\bperformance\s+video\b|\bm\s*/\s*v\b", " ", text, flags=re.I)
    text=re.sub(r"가사|뮤직비디오|뮤비|공식영상|오디오|라이브|리마스터", " ", text, flags=re.I)
    text=re.sub(r"vevo$", "", text, flags=re.I)
    return re.sub(r"[^0-9a-z가-힣ぁ-ゖァ-ヺ一-龯々〆ヵヶ]", "", text)

def effective_app_offset(app_snapshot):
    """Return the single constant offset actually used by the rendered lyric timeline."""
    explicit=app_snapshot.get("effectiveAppOffsetSeconds")
    if explicit is not None:
        value=float(explicit)
        if math.isfinite(value):
            return value
    base=float(app_snapshot.get("lyricOffsetSeconds") or 0)
    manual=float(app_snapshot.get("videoManualAdvanceSeconds") or 0)
    lead_value=app_snapshot.get("lyricLeadSeconds")
    lead=0.04 if lead_value is None else float(lead_value)
    value=base-manual-lead
    if not math.isfinite(value):
        raise ValueError("Invalid effective lyric timeline offset")
    return value

def choose_candidate_for_line(candidates, expected, used):
    """Choose the best unused vocal phrase and preserve its own start time."""
    options=[]
    for candidate in candidates:
        ratio,start,end,first,last=candidate
        signed_error=start-expected
        delta=abs(signed_error)
        if delta<=8.0 and not any(i in used for i in range(first,last+1)):
            options.append((ratio-delta*0.12,ratio,delta,signed_error,first,last,start))
    if not options:
        return None
    _,ratio,delta,signed_error,first,last,start=max(options,key=lambda item:item[0])
    if ratio<0.48:
        return None
    return ratio,delta,signed_error,first,last,start


def fetch_json(url):
    request=urllib.request.Request(url,headers={"User-Agent":"Music-Live-Audio-QA/1.0"})
    with urllib.request.urlopen(request,timeout=15) as response:
        return json.loads(response.read(2_000_000).decode("utf-8-sig"))

def fetch_video_description(video_id):
    request=urllib.request.Request(
        "https://www.youtube.com/watch?v="+video_id,
        headers={"User-Agent":"Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/131 Safari/537.36"})
    try:
        with urllib.request.urlopen(request,timeout=12) as response:
            html=response.read(5_000_000).decode("utf-8",errors="replace")
        match=re.search(r'"shortDescription"\s*:\s*("(?:\\.|[^"\\])*")',html)
        return json.loads(match.group(1)) if match else ""
    except Exception:
        return ""

def identify(video_id):
    meta=fetch_json("https://www.youtube.com/oembed?url="+urllib.parse.quote(
        "https://www.youtube.com/watch?v="+video_id,safe="")+"&format=json")
    title=str(meta.get("title",""))
    author=str(meta.get("author_name",""))
    description=fetch_video_description(video_id)
    cleaned=title
    # Remove leading/trailing lyric labels and trailing show/episode brackets.
    cleaned=re.sub(r"^\s*[\[【(（][^\]】)）]*(?:가사|lyrics?)[^\]】)）]*[\]】)）]\s*","",cleaned,flags=re.I)
    cleaned=re.sub(r"\s*[\[【(（][^\]】)）]*(?:가사|lyrics?)[^\]】)）]*[\]】)）]\s*$","",cleaned,flags=re.I)
    cleaned=re.sub(r"\s*[|｜/ㅣ]\s*(?:가사|lyrics?).*$","",cleaned,flags=re.I).strip()
    cleaned=re.sub(r"\s*[\[【(（][^\]】)）]*[\]】)）]\s*$","",cleaned).strip()
    cleaned=clean_video_suffix(cleaned)

    evidence=title+" "+author+" "+description
    ticktock=re.search(r"\bTICK\s*TOCK\b",title,flags=re.I)
    ticktock_smtm=re.search(r"쇼미더머니\s*12|\bSMTM\s*12\b|SHOW\s*ME\s*THE\s*MONEY\s*12",evidence,flags=re.I)
    ticktock_producer=(re.search(r"ZICO",evidence,flags=re.I)
                       and re.search(r"Crush",evidence,flags=re.I)
                       and re.search(r"prod\.?\s*by",evidence,flags=re.I))
    if ticktock and (ticktock_smtm or ticktock_producer):
        artist="김하온 (HAON), Nosun, Raf Sandou, Marv, 정준혁"
        track="TICK TOCK"
    else:
        # Parse quoted official MV/performance titles as artist + song, not channel + full title.
        quoted=re.match(r"""^(.+?)\s+['"“‘](.+?)['"”’]\s*(?:(?:official\s*)?(?:lyrics?|가사|mv|m\s*/\s*v|music\s*video|performance\s+video|audio))?$""",cleaned,flags=re.I)
        if quoted:
            artist=quoted.group(1).strip()
            track=quoted.group(2).strip()
        else:
            japanese_quoted_title=re.search(r"[「『]([^「」『』]*[ぁ-ゖァ-ヺ一-龯々〆ヵヶ][^「」『』]*)[」』]",title)
            pipe_parts=[part.strip() for part in re.split(r"\s*[|｜]\s*",cleaned) if part.strip()]
            if japanese_quoted_title and len(pipe_parts)>=2:
                artist=pipe_parts[0]
                track=japanese_quoted_title.group(1).strip()
            else:
                localized_japanese=re.match(r"^.{1,120}?[:：]\s*(.{2,100}?)\s*[-–—]\s*(.+)$",cleaned)
                if localized_japanese and re.search(r"[ぁ-ゖァ-ヺ]",title):
                    artist=localized_japanese.group(1).strip()
                    japanese_title_alias=re.search(r"\(([^)]*[ぁ-ゖァ-ヺ][^)]*)\)",title)
                    track=japanese_title_alias.group(1).strip() if japanese_title_alias else localized_japanese.group(2).strip()
                else:
                    match=re.match(r"^(.+?)\s*[-–—]\s*(.+)$",cleaned)
                    if match:
                        artist=match.group(1).strip()
                        track=match.group(2).strip()
                    else:
                        # Some curator uploads prepend Buzz's album number without a separator.
                        buzz=re.match(r"^(버즈|buzz)\s*(?:\d+집\s*)?(.+)$",cleaned,flags=re.I)
                        if buzz:
                            artist="버즈 (Buzz)"
                            track=buzz.group(2).strip()
                        else:
                            artist=author.replace(" - Topic","").strip()
                            track=cleaned
    track=clean_video_suffix(track)
    japanese_parenthetical=re.search(r"\(([^)]*[ぁ-ゖァ-ヺ][^)]*)\)",track)
    if japanese_parenthetical:
        track=japanese_parenthetical.group(1).strip()
    else:
        track=re.sub(r"\s*\([^)]*\)\s*$","",track).strip()
    track=re.sub(r"\s*\([^)]*(?:official|lyrics?|가사|audio|video)[^)]*\)","",track,flags=re.I).strip()
    # Auto-generated music descriptions may identify a track as "Song · Artist".
    # Resolve this only when one side exactly identifies the selected video title.
    if description and (not artist or artist==author):
        for line in description.splitlines():
            credit=re.match(r"^\s*(.{2,180}?)\s[·•]\s(.{2,180})\s*$",line.strip())
            if not credit:
                continue
            left,right=credit.group(1).strip(),credit.group(2).strip()
            left_is_title=norm(left)==norm(track)
            right_is_title=norm(right)==norm(track)
            if left_is_title != right_is_title:
                artist=right if left_is_title else left
                track=left if left_is_title else right
                break
    return title,track,artist,author,description

def measure_first_line_anchor(line_time, candidates, app_offset, max_audio_time=45.0):
    """Measure only the first displayed lyric against its earliest matching vocal phrase.

    This is diagnostic evidence, not an automatic playback correction. ASR word
    timestamps can be uncertain, so callers must retain the raw confidence and
    must not apply the suggested delta without independent confirmation.
    """
    try:
        line_time=float(line_time)
        app_offset=float(app_offset)
    except (TypeError, ValueError):
        return {"verified":False,"reason":"invalid_timing_input"}
    if not math.isfinite(line_time) or not math.isfinite(app_offset):
        return {"verified":False,"reason":"non_finite_timing_input"}
    valid=[]
    for item in candidates or []:
        try:
            similarity,start,end,first,last=item
            similarity=float(similarity);start=float(start);end=float(end)
            first=int(first);last=int(last)
        except (TypeError, ValueError):
            continue
        if (math.isfinite(similarity) and math.isfinite(start) and math.isfinite(end)
                and similarity>=0.72 and 0<=start<=max_audio_time and end>=start
                and first>=0 and last>first):
            valid.append((start,-similarity,end,first,last,similarity))
    if not valid:
        return {"verified":False,"reason":"no_confident_first_line_vocal_match"}
    start,_,end,first,last,similarity=min(valid)
    expected=line_time+app_offset
    residual=start-expected
    return {
        "verified":True,
        "method":"earliest_text_matched_first_lyric_phrase",
        "first_line_vocal_start_seconds":round(start,3),
        "first_line_vocal_end_seconds":round(end,3),
        "first_line_expected_display_seconds":round(expected,3),
        "first_line_signed_error_seconds":round(residual,3),
        # The app's positive calibration advances lyrics; a positive residual
        # means the vocal starts later, so the required calibration delta is negative.
        "first_line_suggested_offset_delta_seconds":round(-residual,3),
        "first_line_text_similarity":round(similarity,3),
        "first_line_matched_word_count":last-first+1,
        "measurement_uncertainty_seconds":None,
        "calibration_eligible":False,
        "calibration_block_reason":"ASR timestamp uncertainty has not been independently measured or repeat-confirmed",
        "automatic_correction_applied":False,
        "warning":"ASR word timestamps are diagnostic estimates; confirm independently before changing playback timing."
    }

def fit_affine_timing_model(anchors):
    """Robustly fit vocal_time = scale * baseline_lyric_time + offset.

    Anchors are (baseline lyric time, recognized vocal start, text similarity).
    Theil-Sen median pairwise slopes and median intercept resist a few bad ASR
    phrase matches. The result is a proposal only; it is never auto-applied.
    """
    points=[]
    for item in anchors or []:
        if not isinstance(item,(tuple,list)) or len(item)<2:
            continue
        x,y=float(item[0]),float(item[1])
        similarity=float(item[2]) if len(item)>2 else 1.0
        if math.isfinite(x) and math.isfinite(y) and math.isfinite(similarity) and similarity>=0.48:
            points.append((x,y,similarity))
    points.sort(key=lambda p:p[0])
    if len(points)<8:
        return {"eligible":False,"reason":"fewer_than_8_anchors","anchor_count":len(points)}
    span=points[-1][0]-points[0][0]
    if span<20.0:
        return {"eligible":False,"reason":"anchors_not_distributed_over_time","anchor_count":len(points),"anchor_span_seconds":round(span,3)}
    def fit(source):
        slopes=[]
        for i,left in enumerate(source):
            for right in source[i+1:]:
                dx=right[0]-left[0]
                if dx>=2.0:
                    slopes.append((right[1]-left[1])/dx)
        if not slopes:
            return None
        scale=sorted(slopes)[len(slopes)//2]
        intercepts=sorted(p[1]-scale*p[0] for p in source)
        intercept=intercepts[len(intercepts)//2]
        return scale,intercept
    model=fit(points)
    if not model:
        return {"eligible":False,"reason":"insufficient_time_separation","anchor_count":len(points)}
    scale,intercept=model
    residuals=[p[1]-(scale*p[0]+intercept) for p in points]
    inliers=[p for p,r in zip(points,residuals) if abs(r)<=0.75]
    if len(inliers)>=8 and len(inliers)<len(points):
        refined=fit(inliers)
        if refined:
            scale,intercept=refined
            points=inliers
            residuals=[p[1]-(scale*p[0]+intercept) for p in points]
            span=points[-1][0]-points[0][0]
    absolute=sorted(abs(r) for r in residuals)
    median=absolute[len(absolute)//2]
    p90=absolute[min(len(absolute)-1,math.ceil(len(absolute)*0.90)-1)]
    constant_intercept=sorted(p[1]-p[0] for p in points)[len(points)//2]
    constant_residuals=sorted(abs(p[1]-(p[0]+constant_intercept)) for p in points)
    constant_median=constant_residuals[len(constant_residuals)//2]
    improvement=(constant_median-median)/max(constant_median,0.001)
    eligible=(len(points)>=8 and span>=20.0 and 0.90<=scale<=1.10
              and median<=0.35 and p90<=0.75 and improvement>=0.35
              and abs(scale-1.0)>=0.005)
    reason="eligible_for_review" if eligible else "confidence_thresholds_not_met"
    return {
        "eligible":eligible,"reason":reason,"anchor_count":len(points),
        "anchor_span_seconds":round(span,3),"scale":round(scale,6),
        "offset_seconds":round(intercept,3),
        "median_residual_seconds":round(median,3),
        "p90_residual_seconds":round(p90,3),
        "constant_model_median_residual_seconds":round(constant_median,3),
        "improvement_over_constant":round(improvement,3),
        "mean_text_similarity":round(sum(p[2] for p in points)/len(points),3)
    }



def validate_affine_anchor_coverage(anchors, lyric_times):
    """Require drift anchors to cover most of the lyric timeline, not one section."""
    times=sorted(
        float(item[0]) for item in (anchors or [])
        if isinstance(item,(tuple,list)) and len(item)>=2
        and math.isfinite(float(item[0]))
    )
    lyric_values=sorted(
        float(value) for value in (lyric_times or [])
        if math.isfinite(float(value))
    )
    if len(times)<8 or len(lyric_values)<2:
        return {"eligible":False,"reason":"insufficient_anchors_or_lyric_timeline",
                "anchor_count":len(times),"anchor_span_seconds":0.0,"covered_quarters":0}
    lyric_span=lyric_values[-1]-lyric_values[0]
    anchor_span=times[-1]-times[0]
    required_span=max(20.0,lyric_span*0.60)
    if lyric_span<=0 or anchor_span<required_span:
        return {"eligible":False,"reason":"anchors_do_not_cover_most_of_lyric_timeline",
                "anchor_count":len(times),"anchor_span_seconds":round(anchor_span,3),
                "required_span_seconds":round(required_span,3),"covered_quarters":0}
    counts=[0,0,0,0]
    for value in times:
        bucket=min(3,max(0,int((value-lyric_values[0])/lyric_span*4)))
        counts[bucket]+=1
    covered=sum(1 for count in counts if count>=2)
    eligible=covered>=3
    return {"eligible":eligible,
            "reason":"sufficient_timeline_coverage" if eligible else "anchors_clustered_in_timeline",
            "anchor_count":len(times),"anchor_span_seconds":round(anchor_span,3),
            "required_span_seconds":round(required_span,3),
            "covered_quarters":covered,"quarter_anchor_counts":counts}

def verify(audio_path,video_id,app_snapshot,identified=None):
    report={"app_lyrics_loaded":False,"identity_verified":False,
            "transcription_verified":False,"lyric_content_verified":False,
            "vocal_sync_verified":False,"overall":"UNVERIFIED",
            "audio_file_retained":False}
    try:
        identity=identified if isinstance(identified,(tuple,list)) and len(identified)==5 else identify(video_id)
        video_title,expected_title,expected_artist,channel,description=identity
        app_snapshot=app_snapshot if isinstance(app_snapshot,dict) else {}
        lines=[x for x in app_snapshot.get("lines",[]) if isinstance(x,dict)
               and str(x.get("text") or "").strip()
               and isinstance(x.get("time"),(int,float)) and float(x["time"])>=0]
        track=app_snapshot.get("track") or {}
        app_title=str(track.get("title") or "")
        app_artist=str(track.get("artist") or "")
        title_norm=norm(expected_title)
        app_title_norm=norm(app_title)
        title_score=difflib.SequenceMatcher(None,title_norm,app_title_norm).ratio()
        if title_norm and app_title_norm.endswith(title_norm):
            title_score=1.0
        if norm(expected_artist)==norm("김하온 (HAON), Nosun, Raf Sandou, Marv, 정준혁"):
            # Keep the full credited collaboration as an exact identity, while
            # also allowing a provider to name one credited performer.
            artist_candidates=[expected_artist,"김하온","HAON","Nosun","Raf Sandou","Marv","정준혁"]
        elif norm(expected_artist) in (norm("Car, the garden"),norm("카더가든")):
            artist_candidates=["Car, the garden","카더가든"]
        elif norm(expected_artist) in (norm("back number"),norm("백넘버")):
            artist_candidates=["back number","백넘버"]
        else:
            # A comma can be part of a single artist name; never split credits blindly.
            artist_candidates=[expected_artist]
        artist_candidates.extend(re.findall(r"\(([^)]+)\)",expected_artist))
        app_artist_norm=norm(app_artist)
        candidate_artist_norms={norm(candidate) for candidate in artist_candidates if norm(candidate)}
        artist_score=(1.0 if app_artist_norm and app_artist_norm in candidate_artist_norms else
                      max((difflib.SequenceMatcher(None,norm(candidate),app_artist_norm).ratio()
                           for candidate in artist_candidates if norm(candidate)),default=0.0))
        # Regression tests require near-exact title and credited-artist identity.
        # Artist aliases and multi-performer credits are expanded above before scoring.
        identity_ok=bool(title_norm and app_title_norm and title_score>=0.92 and artist_score>=0.90)
        report.update(video_title=video_title,expected_title=expected_title,expected_artist=expected_artist,
                      app_track_title=app_title,app_track_artist=app_artist,
                      app_lyric_source=str(track.get("source") or ""),
                      app_upstream_provider=str(track.get("upstreamProvider") or ""),
                      app_timing_basis=str(app_snapshot.get("timingBasis") or ""),
                      app_lyric_offset_seconds=round(float(app_snapshot.get("lyricOffsetSeconds") or 0),3),
                      app_timed_line_count=len(lines),app_plain_lyrics_present=bool(app_snapshot.get("plainLyricsPresent")),
                      title_identity_score=round(title_score,3),artist_identity_score=round(artist_score,3),
                      identity_verified=identity_ok,app_lyrics_loaded=len(lines)>=2)
        if not identity_ok:
            report["reason"]="The app did not load a unique lyric track matching the selected video's title and artist"
            return report
        if audio_path is None:
            report["overall"]="IDENTITY_ONLY"
            report["reason"]="Audio capture intentionally skipped for this retrieval-only video fixture"
            return report
        # Decode the captured 16 kHz WAV ourselves and pass PCM samples to
        # faster-whisper. This avoids PyAV's file-opening metadata_errors
        # incompatibility in some GitHub runner images.
        with wave.open(str(audio_path),"rb") as wav:
            channels=wav.getnchannels()
            sample_width=wav.getsampwidth()
            sample_rate=wav.getframerate()
            raw=wav.readframes(wav.getnframes())
        if sample_width!=2 or sample_rate!=16000:
            raise ValueError("Expected 16-bit, 16 kHz verification audio")
        samples=array.array("h")
        samples.frombytes(raw)
        if sys.byteorder!="little":
            samples.byteswap()
        if channels>1:
            mono=array.array("h")
            for index in range(0,len(samples),channels):
                frame=samples[index:index+channels]
                if frame: mono.append(round(sum(frame)/len(frame)))
            samples=mono
        if not samples:
            report["reason"]="No captured audio samples; vocal synchronization cannot be verified"
            return report
        audio_rms=math.sqrt(sum(int(value)*int(value) for value in samples)/len(samples))/32768
        report["captured_audio_rms"]=round(audio_rms,6)
        if audio_rms<0.002:
            report["reason"]="No audible audio was captured; lyric content loaded but vocal synchronization is unverified"
            return report
        import numpy as np
        audio=np.asarray(samples,dtype=np.float32)/32768.0
        from faster_whisper import WhisperModel
        model=WhisperModel("small",device="cpu",compute_type="int8")
        segments,info=model.transcribe(audio,language=None,beam_size=5,
                                      vad_filter=True,word_timestamps=True)
        words=[]
        for segment in segments:
            segment_words=getattr(segment,"words",None) or []
            if segment_words:
                for word in segment_words:
                    text=norm(word.word)
                    if text:
                        words.append((float(word.start),float(word.end),text))
            else:
                text=norm(segment.text)
                if text:
                    words.append((float(segment.start),float(segment.end),text))
        report["asr_language"]=info.language
        report["asr_language_probability"]=round(float(getattr(info,"language_probability",0) or 0),3)
        report["asr_word_count"]=len(words)
        report["transcription_verified"]=bool(len(words)>=6 and info.language_probability>=0.35)
        # Keep only an opaque fingerprint and timing coverage in the CI report.
        # Recognized words remain transient and are never persisted as lyrics.
        transcript_for_fingerprint=" ".join(item[2] for item in words)
        report["asr_candidate_fingerprint"]=hashlib.sha256(transcript_for_fingerprint.encode("utf-8")).hexdigest()[:16] if transcript_for_fingerprint else None
        report["asr_candidate_start_seconds"]=round(words[0][0],3) if words else None
        report["asr_candidate_end_seconds"]=round(words[-1][1],3) if words else None
        if not report["transcription_verified"]:
            report["reason"]="Speech recognition did not produce sufficiently confident vocal text"
            return report
        if len(lines)<6:
            report["overall"]="ASR_CANDIDATE_ONLY"
            report["asr_candidate_available"]=True
            report["reason"]="ASR produced a candidate transcript, but the app supplied fewer than six timed lyric lines; content matching and sync remain unverified"
            return report

        # Build candidate vocal word groups for each displayed app lyric line.
        candidates_by_line=[]
        for line in lines:
            target=norm(line["text"])
            candidates=[]
            if len(target)<3:
                candidates_by_line.append(candidates);continue
            for start_index in range(len(words)):
                joined=""
                for end_index in range(start_index,min(len(words),start_index+12)):
                    joined+=words[end_index][2]
                    if len(joined)>len(target)*1.8+8: break
                    if len(joined)<max(2,int(len(target)*0.45)): continue
                    ratio=difflib.SequenceMatcher(None,target,joined).ratio()
                    if target in joined or joined in target:
                        ratio=max(ratio,min(len(target),len(joined))/max(len(target),len(joined)))
                    if ratio>=0.43:
                        candidates.append((ratio,words[start_index][0],words[end_index][1],start_index,end_index))
            candidates_by_line.append(candidates)

        # Isolate the first displayed lyric as its own diagnostic anchor.
        # This never mutates source timestamps or changes the app's runtime offset.
        app_offset_for_anchor=effective_app_offset(app_snapshot)
        first_line_anchor=measure_first_line_anchor(
            float(lines[0]["time"]),candidates_by_line[0],app_offset_for_anchor
        )

        def score_constant_offset(offset):
            matches=[]
            used=set()
            for line_index,line in enumerate(lines):
                expected=float(line["time"])+offset
                selected=choose_candidate_for_line(candidates_by_line[line_index],expected,used)
                if selected:
                    ratio,delta,signed_error,first,last,start=selected
                    matches.append((ratio,delta,signed_error,line_index,start))
                    used.update(range(first,last+1))
            if not matches:
                return None
            errors=sorted(item[1] for item in matches)
            median=errors[len(errors)//2]
            average=sum(item[0] for item in matches)/len(matches)
            quality=len(matches)*2+average-median*0.5
            return (quality,round(float(offset),3),matches,median,average)

        # Fit one constant offset across the whole song. A coarse pass finds the
        # neighborhood; a short fine pass resolves it to 25 ms without inventing
        # per-section or progressive timing corrections.
        best=None
        for offset_step in range(-180,181):
            candidate=score_constant_offset(offset_step*0.25)
            if candidate and (best is None or candidate[0]>best[0]):
                best=candidate
        if best:
            coarse_offset=best[1]
            for fine_step in range(-10,11):
                candidate=score_constant_offset(coarse_offset+fine_step*0.025)
                if candidate and (candidate[0]>best[0] or
                                  (candidate[0]==best[0] and candidate[3]<best[3])):
                    best=candidate

        if not best:
            report["reason"]="No reliable match between the app's displayed lyrics and recognized vocals"
            return report
        _,offset,matches,median,average=best
        eligible=sum(1 for line in lines if float(line["time"])<=float(words[-1][1])+2.5)
        ratio=len(matches)/max(1,eligible)
        signed_residuals=sorted(item[2] for item in matches)
        absolute_residuals=sorted(abs(value) for value in signed_residuals)
        median_signed=signed_residuals[len(signed_residuals)//2]
        p90_index=max(0,min(len(absolute_residuals)-1,math.ceil(len(absolute_residuals)*0.90)-1))
        p90_residual=absolute_residuals[p90_index]
        app_offset=effective_app_offset(app_snapshot)
        offset_error=abs(offset-app_offset)
        content_ok=len(matches)>=8 and ratio>=0.40 and average>=0.50
        affine_anchors=[
            (float(lines[item[3]]["time"])+app_offset,float(item[4]),float(item[0]))
            for item in matches if 0<=item[3]<len(lines)
        ]
        affine=fit_affine_timing_model(affine_anchors)
        affine_coverage=validate_affine_anchor_coverage(
            affine_anchors,
            [float(line["time"])+app_offset for line in lines
             if float(line["time"])<=float(words[-1][1])+2.5]
        )
        affine_candidate=bool(affine.get("eligible"))
        drift_detected=content_ok and affine_candidate and bool(affine_coverage.get("eligible"))
        # A mathematically plausible fit with incomplete song coverage is not a
        # pass: it remains inconclusive rather than being mistaken for constant sync.
        insufficient_drift_coverage=content_ok and affine_candidate and not affine_coverage.get("eligible")
        # An affine fit is a reviewable calibration proposal, never an automatic
        # correction. The app remains on its existing timing until approved.
        sync_ok=(content_ok and not affine_candidate and median<=0.35 and offset_error<=0.25)
        report.update(matched_vocal_lines=len(matches),eligible_lyric_lines=eligible,
                      matched_line_ratio=round(ratio,3),
                      offset_model="affine_drift_detected" if drift_detected else "single_constant_offset",
                      offset_search_resolution_seconds=0.025,
                      estimated_video_intro_or_lyric_offset_seconds=round(offset,3),
                      median_vocal_word_start_error_seconds=round(median,3),
                      median_signed_vocal_lyric_residual_seconds=round(median_signed,3),
                      p90_vocal_lyric_residual_seconds=round(p90_residual,3),
                      mean_text_similarity=round(average,3),
                      drift_detected=drift_detected,
                      affine_calibration=affine,
                      affine_anchor_coverage=affine_coverage,
                      automatic_correction_applied=False,
                      proposed_runtime_calibration=(
                          {"model":"affine_v1","scale":affine["scale"],
                           "offsetSeconds":affine["offset_seconds"],
                           "anchorCount":affine["anchor_count"],
                           "anchorSpanSeconds":affine["anchor_span_seconds"],
                           "medianResidualSeconds":affine["median_residual_seconds"],
                           "p90ResidualSeconds":affine["p90_residual_seconds"]}
                          if drift_detected else None))
        report.update(app_applied_offset_seconds=round(app_offset,3),
                      first_line_anchor=first_line_anchor,
                      video_manual_advance_seconds=round(float(app_snapshot.get("videoManualAdvanceSeconds") or 0),3),
                      lyric_lead_seconds=round(float(app_snapshot.get("lyricLeadSeconds",0.04) if app_snapshot.get("lyricLeadSeconds") is not None else 0.04),3),
                      app_to_vocal_offset_error_seconds=round(offset_error,3))
        report["lyric_content_verified"]=content_ok
        report["vocal_sync_verified"]=sync_ok
        report["overall"]="PASS" if sync_ok else "INCONCLUSIVE" if not content_ok else "FAIL"
        if not sync_ok:
            if insufficient_drift_coverage:
                report["overall"]="INCONCLUSIVE"
                report["reason"]="A progressive-drift candidate was found, but anchors do not cover enough of the full lyric timeline"
            elif drift_detected:
                report["reason"]="Progressive lyric drift detected; review the proposed affine calibration. No runtime correction was applied."
            elif not content_ok:
                report["reason"]="Too few high-confidence matching vocal lines to verify a whole-song timing model"
            elif offset_error>0.25:
                report["reason"]=f"Measured constant vocal offset ({offset:.3f}s) differs from the app timeline offset ({app_offset:.3f}s)"
            else:
                report["reason"]="Whole-song vocal-to-lyric residual exceeds 0.35 seconds"
        return report
    except Exception as exc:
        report["reason"]=type(exc).__name__+": "+str(exc)[:300]
        return report

if __name__=="__main__":
    if len(sys.argv)!=4: raise SystemExit("usage: lyric_audio_verify.py AUDIO.wav VIDEO_ID APP_SNAPSHOT.json")
    snapshot=json.loads(Path(sys.argv[3]).read_text(encoding="utf-8"))
    print(json.dumps(verify(Path(sys.argv[1]),sys.argv[2],snapshot),ensure_ascii=False,indent=2))
