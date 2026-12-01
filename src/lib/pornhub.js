import superagent from 'superagent';
import cheerio from 'cheerio';
import _ from 'lodash';
import Logger from './logger';
import { LOG_MODE } from '../config';

const log = new Logger({
  mode: LOG_MODE,
});

exports.getInfos = function (query) {
  const baseUrl = 'https://www.pornhub.com/video';
  const page = (query !== undefined && query.page > 0) ?
    query.page
    :
    1;
  const word = (query !== undefined && query.word !== undefined
    && query.word.length > 0) ?
    query.word
    :
    '';
  let url = baseUrl;
  if (word.length > 0) {
    url += `/search?search=${word}&page=${page}`;
  } else {
    url += `?page=${page}`;
  }
  url = encodeURI(url);
  const pm = new Promise((resolve, reject) => {
    superagent
      .get(url)
      .timeout({
        response: 30 * 1000,
        deadline: 60 * 1000,
      })
      .end((err, res) => {
        if (err) {
          // reject(err);
          console.log('\n');
          log.warn('throw an error! download next page!');
          log.error(err.message);
          resolve([]);
          return;
        }
        try {
          const $ = cheerio.load(res.text);
          const infos = [];
          $('.videoblock.videoBox').each((idx, element) => {
            const $element = $(element);
            const info = {
              title: $element.find('.img.videoPreviewBg').find('.img').attr('title'),
              imgUrl: $element
                .find('.img.videoPreviewBg')
                .find('.img')
                .find('img')
                .attr('src'),
              key: element.attribs["_vkey"],
            };
            infos.push(info);
          });
          resolve(infos);
        } catch (error) {
          console.log('\n');
          log.warn('throw an error! download next page!');
          log.error(error.message);
          resolve([]);
        }
      });
  });
  return pm;
};

const getBestQuality = (infoArr) => {
  const qs = [];
  const ins = [];
  for (const info of infoArr) {
    if (info.videoUrl.length > 0) {
      qs.push(info);
      ins.push(parseInt(info.quality, 10));
    }
  }
  const m = _.max(ins);
  if (m) {
    for (const info of infoArr) {
      if (m === parseInt(info.quality, 10)) {
        return info.videoUrl;
      }
    }
  } else {
    return '';
  }
};

exports.getDownloadUrlFromKey = function (key) {
  const pm = new Promise((resolve, reject) => {
    const pageUrl = `https://www.pornhub.com/view_video.php?viewkey=${key}`;
    superagent
      .get(pageUrl)
      .set('User-Agent', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36')
      .set('Accept', 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8')
      .set('Accept-Language', 'en-US,en;q=0.5')
      .set('Referer', 'https://www.pornhub.com/')
      .ok(() => true)
      .timeout({
        response: 30 * 1000,
        deadline: 60 * 1000,
      })
      .end((err, res) => {
        if (err) {
          console.log('\n');
          log.warn('throw an error! download next page!');
          log.error(err.message);
          resolve('');
          return;
        }

        // Try modern pattern first: flashvars_... = { ... mediaDefinitions ... }
        let infoArr = null;

        // Pattern 1: var flashvars_XXXX = { ... }
        const flashMatch = res.text.match(/var\s+flashvars_\w+\s*=\s*(\{[\s\S]*?\});\s*\n/);
        if (flashMatch) {
          try {
            const flashObj = JSON.parse(flashMatch[1]);
            if (flashObj.mediaDefinitions) {
              infoArr = flashObj.mediaDefinitions;
            }
          } catch (e) { /* try next pattern */ }
        }

        // Pattern 2: legacy "mediaDefinitions" text marker
        if (!infoArr) {
          const startIndex = res.text.indexOf('mediaDefinitions');
          const endIndex = res.text.indexOf('video_unavailable_country');
          if (startIndex !== -1 && endIndex !== -1) {
            let str = res.text.substring(startIndex, endIndex);
            str = str.substring(18, str.length - 2);
            try {
              infoArr = JSON.parse(str);
            } catch (e) { /* try next pattern */ }
          }
        }

        // Pattern 3: JSON blob anywhere containing videoUrl + quality
        if (!infoArr) {
          const mdMatch = res.text.match(/"mediaDefinitions"\s*:\s*(\[[\s\S]*?\])\s*[,}]/);
          if (mdMatch) {
            try {
              infoArr = JSON.parse(mdMatch[1]);
            } catch (e) { /* give up */ }
          }
        }

        if (infoArr && infoArr.length > 0) {
          resolve(getBestQuality(infoArr));
        } else {
          log.warn('Could not parse video definitions from page.');
          log.debug(`HTTP Status: ${res.status}`);
          log.debug(`Page URL: ${pageUrl}`);
          // Print first 2000 chars of page for diagnosis
          log.debug('--- PAGE SNIPPET ---');
          console.log(res.text.substring(0, 2000));
          log.debug('--- END SNIPPET ---');
          resolve('');
        }
      });
  });
  return pm;
};
