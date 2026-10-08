#!/usr/bin/env ruby
# Pre-renders page 1 of every publication PDF to assets/img/papers/<slug>.jpg
# and records the mapping in _data/paper_thumbs.yml (pdf → image path).
#
#   Requires poppler (pdftoppm):  brew install poppler  |  apt install poppler-utils
#   Run from the repo root:       ruby scripts/make_thumbs.rb [--force]
#
# In the template:  {% assign thumb = site.data.paper_thumbs[pub.pdf] %}

require "yaml"
require "open-uri"
require "tmpdir"
require "fileutils"

OUT_DIR = "assets/img/papers"
MAP     = "_data/paper_thumbs.yml"
WIDTH   = 600 # px — 2× the largest card on screen
force   = ARGV.include?("--force")

FileUtils.mkdir_p(OUT_DIR)
pubs = YAML.load_file("_data/publications.yml")
map  = File.exist?(MAP) ? (YAML.load_file(MAP) || {}) : {}

slug = ->(s) { s.unicode_normalize(:nfkd).gsub(/[^\x00-\x7F]/, "").downcase.gsub(/[^a-z0-9]+/, "-").gsub(/^-|-$/, "")[0, 60] }

pubs.each do |pub|
  pdf = pub["pdf"] or next
  out = File.join(OUT_DIR, "#{slug.(pub['title'])}.jpg")
  if File.exist?(out) && !force
    map[pdf] = "/" + out
    next
  end
  Dir.mktmpdir do |dir|
    src = File.join(dir, "paper.pdf")
    if pdf.start_with?("http")
      URI.open(pdf, "User-Agent" => "thumb-builder") { |r| File.binwrite(src, r.read) }
    else
      FileUtils.cp(pdf.sub(%r{^\./}, ""), src)
    end
    ok = system("pdftoppm", "-f", "1", "-l", "1", "-jpeg", "-jpegopt", "quality=82",
                "-scale-to-x", WIDTH.to_s, "-scale-to-y", "-1", "-singlefile", src, out.sub(/\.jpg$/, ""))
    if ok
      map[pdf] = "/" + out
      puts "✓ #{out}"
    else
      warn "✗ #{pub['title']}"
    end
  end
rescue => e
  warn "✗ #{pub['title']}: #{e.message}"
end

File.write(MAP, map.to_yaml)
puts "Wrote #{MAP} (#{map.size} entries)"
