"""Reads exports the way other programs do, and prints every clip of them as JSON.

FCPXML: valid against Apple's DTD, then its lanes and offsets are resolved. OTIO: with the official library.
Usage: python -I read.py <dtd> <file>...
"""
import json
import sys
import urllib.parse
from fractions import Fraction

import opentimelineio as otio
from lxml import etree


def seconds(text):
    assert text.endswith('s'), text
    return Fraction(text[:-1])


def read_fcpxml(path, dtd):
    tree = etree.parse(path, etree.XMLParser(resolve_entities=False, no_network=True, load_dtd=False))
    if not dtd.validate(tree):
        raise ValueError(str(dtd.error_log.filter_from_errors()))
    root = tree.getroot()
    formats = {item.get('id'): item for item in root.iter('format')}
    assets = {item.get('id'): item for item in root.iter('asset')}
    sequence = root.find('.//sequence')
    frame = seconds(formats[sequence.get('format')].get('frameDuration'))
    clips, markers = [], []

    def whole(value, what):
        assert (value / frame).denominator == 1, f'{path}: {what} {value} is not a whole frame'
        return int(value / frame)

    def place(item, start_of_parent, clock_of_parent):
        """An item sits at its offset, told by the clock of what it hangs from."""
        at = start_of_parent + seconds(item.get('offset')) - clock_of_parent
        length = seconds(item.get('duration'))
        clock = seconds(item.get('start', '0s'))
        if item.tag != 'gap':
            asset = assets[item.get('ref')]
            begins, lasts = seconds(asset.get('start')), seconds(asset.get('duration'))
            points = [(seconds(point.get('time')), seconds(point.get('value'))) for point in item.iterfind('timeMap/timept')]
            source, speed = clock, Fraction(1)
            if points:
                speed = (points[1][1] - points[0][1]) / (points[1][0] - points[0][0])
                source = points[0][1] + (clock - points[0][0]) * speed
                assert points[-1][0] >= clock + length, f'{path}: the map of {item.get("name")} ends before its clip'
                assert points[-1][1] <= begins + lasts, f'{path}: the map of {item.get("name")} goes past its file'
            elif item.tag == 'asset-clip':
                assert source + length <= begins + lasts, f'{path}: {item.get("name")} goes past its file'
            still = item.tag == 'video'
            assert still or source >= begins, f'{path}: {item.get("name")} starts before its file'
            clips.append({
                'at': whole(at, 'the start'), 'frames': whole(length, 'the length'), 'lane': int(item.get('lane', 0)), 'name': item.get('name'),
                'url': asset.find('media-rep').get('src'), 'source': 0 if still else float(source - begins), 'speed': float(speed), 'kind': 'still' if still else 'picture' if asset.get('hasVideo') else 'sound',
                'media': float(lasts), 'begins': float(begins),
            })
        for child in item:
            if child.get('lane') is not None:
                place(child, at, clock)
            elif child.tag == 'marker':
                markers.append([whole(at + seconds(child.get('start')) - clock, 'a marker'), child.get('value')])

    end = Fraction(0)
    for item in sequence.find('spine'):
        assert seconds(item.get('offset')) == end, f'{path}: a hole in the storyline'
        place(item, Fraction(0), Fraction(0))
        end += seconds(item.get('duration'))
    assert end == seconds(sequence.get('duration')), f'{path}: the storyline and the sequence differ in length'
    return {'rate': float(1 / frame), 'frames': whole(end, 'the end'), 'clips': clips, 'markers': sorted(markers)}


def read_otio(path):
    timeline = otio.adapters.read_from_file(path)
    clips = []
    rate = None
    for tracks, sign in ((timeline.video_tracks(), 1), (timeline.audio_tracks(), -1)):
        for index, track in enumerate(tracks):
            for clip in track.find_clips():
                media = clip.media_reference
                assert track.enabled and clip.enabled, f'{path}: {clip.name} is off'
                assert isinstance(media, otio.schema.ExternalReference), f'{path}: {clip.name} has no file'
                used, there = clip.source_range, media.available_range
                rate = rate or used.duration.rate
                assert used.duration.rate == rate, f'{path}: {clip.name} counts at another rate'
                speed = 1.0
                for effect in clip.effects:
                    assert type(effect) is otio.schema.LinearTimeWarp, f'{path}: unknown effect {effect}'
                    speed *= effect.time_scalar
                placed = track.trimmed_range_of_child(clip)
                source = used.start_time.to_seconds() - there.start_time.to_seconds()
                assert source > -1e-9 and source + (used.duration.value - 1) * speed / rate < there.duration.to_seconds(), f'{path}: {clip.name} goes past its file'
                kind = 'picture' if sign > 0 else 'sound'
                if sign > 0 and media.metadata['ai_video_editor']['media_type'] == 'image':
                    kind = 'still'
                clips.append({
                    'at': placed.start_time.value, 'frames': placed.duration.value, 'lane': sign * (index + (sign < 0)), 'name': clip.name, 'url': media.target_url,
                    'source': source, 'speed': speed, 'kind': kind, 'media': there.duration.to_seconds(), 'begins': there.start_time.to_seconds(), 'copy': 'sound_of' in track.metadata['ai_video_editor'],
                })
    markers = sorted([marker.marked_range.start_time.value, marker.name] for marker in timeline.tracks.markers)
    return {'rate': rate, 'frames': timeline.duration().value, 'clips': clips, 'markers': markers}


def main():
    with open(sys.argv[1], 'rb') as file:
        dtd = etree.DTD(file)
    found = {}
    for path in sys.argv[2:]:
        made = read_otio(path) if path.endswith('.otio') else read_fcpxml(path, dtd)
        for clip in made['clips']:
            clip['file'] = urllib.parse.unquote(clip['url'])
        found[path] = made
    json.dump(found, sys.stdout)


main()
