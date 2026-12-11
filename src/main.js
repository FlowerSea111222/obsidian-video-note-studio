const obsidian = require("obsidian");
const { createDiv } = obsidian;
const {
  Plugin, ItemView, WorkspaceLeaf, Notice, PluginSettingTab, Setting, Modal,
  FuzzySuggestModal, TFile, TFolder, TAbstractFile, normalizePath, requestUrl, MarkdownRenderer, setIcon, Platform,
} = obsidian;

let cp = null;
try { cp = require("child_process"); } catch (e) { cp = null; }

// Node 内置模块统一在顶部引入一次（原实现里散落着 70 多处 require("fs"/"path"/"os")，
// 每次调用都要走一遍模块解析；桌面端一定存在，移动端拿不到时降级成 null，由调用方兜底）
const nodeFs = (() => { try { return require("fs"); } catch (e) { return null; } })();
const nodePath = (() => { try { return require("path"); } catch (e) { return null; } })();
const nodeOs = (() => { try { return require("os"); } catch (e) { return null; } })();
/** 往系统临时目录写诊断 JSON（原实现里这段模板重复了 20 多次） */
function writeTmpJson(name, data) {
  if (!nodeFs || !nodePath || !nodeOs) return;
  try { nodeFs.writeFileSync(nodePath.join(nodeOs.tmpdir(), name), JSON.stringify(data, null, 2)); } catch (e) { /* 诊断失败不影响主流程 */ }
}
const qrGenerator = (() => {
  const module = { exports: {} };
  const exports = module.exports;

//---------------------------------------------------------------------
//
// QR Code Generator for JavaScript
//
// Copyright (c) 2009 Kazuhiko Arase
//
// URL: http://www.d-project.com/
//
// Licensed under the MIT license:
//  http://www.opensource.org/licenses/mit-license.php
//
// The word 'QR Code' is registered trademark of
// DENSO WAVE INCORPORATED
//  http://www.denso-wave.com/qrcode/faqpatent-e.html
//
//---------------------------------------------------------------------

var qrcode = function() {

  //---------------------------------------------------------------------
  // qrcode
  //---------------------------------------------------------------------

  /**
   * qrcode
   * @param typeNumber 1 to 40
   * @param errorCorrectionLevel 'L','M','Q','H'
   */
  var qrcode = function(typeNumber, errorCorrectionLevel) {

    var PAD0 = 0xEC;
    var PAD1 = 0x11;

    var _typeNumber = typeNumber;
    var _errorCorrectionLevel = QRErrorCorrectionLevel[errorCorrectionLevel];
    var _modules = null;
    var _moduleCount = 0;
    var _dataCache = null;
    var _dataList = [];

    var _this = {};

    var makeImpl = function(test, maskPattern) {

      _moduleCount = _typeNumber * 4 + 17;
      _modules = function(moduleCount) {
        var modules = new Array(moduleCount);
        for (var row = 0; row < moduleCount; row += 1) {
          modules[row] = new Array(moduleCount);
          for (var col = 0; col < moduleCount; col += 1) {
            modules[row][col] = null;
          }
        }
        return modules;
      }(_moduleCount);

      setupPositionProbePattern(0, 0);
      setupPositionProbePattern(_moduleCount - 7, 0);
      setupPositionProbePattern(0, _moduleCount - 7);
      setupPositionAdjustPattern();
      setupTimingPattern();
      setupTypeInfo(test, maskPattern);

      if (_typeNumber >= 7) {
        setupTypeNumber(test);
      }

      if (_dataCache == null) {
        _dataCache = createData(_typeNumber, _errorCorrectionLevel, _dataList);
      }

      mapData(_dataCache, maskPattern);
    };

    var setupPositionProbePattern = function(row, col) {

      for (var r = -1; r <= 7; r += 1) {

        if (row + r <= -1 || _moduleCount <= row + r) continue;

        for (var c = -1; c <= 7; c += 1) {

          if (col + c <= -1 || _moduleCount <= col + c) continue;

          if ( (0 <= r && r <= 6 && (c == 0 || c == 6) )
              || (0 <= c && c <= 6 && (r == 0 || r == 6) )
              || (2 <= r && r <= 4 && 2 <= c && c <= 4) ) {
            _modules[row + r][col + c] = true;
          } else {
            _modules[row + r][col + c] = false;
          }
        }
      }
    };

    var getBestMaskPattern = function() {

      var minLostPoint = 0;
      var pattern = 0;

      for (var i = 0; i < 8; i += 1) {

        makeImpl(true, i);

        var lostPoint = QRUtil.getLostPoint(_this);

        if (i == 0 || minLostPoint > lostPoint) {
          minLostPoint = lostPoint;
          pattern = i;
        }
      }

      return pattern;
    };

    var setupTimingPattern = function() {

      for (var r = 8; r < _moduleCount - 8; r += 1) {
        if (_modules[r][6] != null) {
          continue;
        }
        _modules[r][6] = (r % 2 == 0);
      }

      for (var c = 8; c < _moduleCount - 8; c += 1) {
        if (_modules[6][c] != null) {
          continue;
        }
        _modules[6][c] = (c % 2 == 0);
      }
    };

    var setupPositionAdjustPattern = function() {

      var pos = QRUtil.getPatternPosition(_typeNumber);

      for (var i = 0; i < pos.length; i += 1) {

        for (var j = 0; j < pos.length; j += 1) {

          var row = pos[i];
          var col = pos[j];

          if (_modules[row][col] != null) {
            continue;
          }

          for (var r = -2; r <= 2; r += 1) {

            for (var c = -2; c <= 2; c += 1) {

              if (r == -2 || r == 2 || c == -2 || c == 2
                  || (r == 0 && c == 0) ) {
                _modules[row + r][col + c] = true;
              } else {
                _modules[row + r][col + c] = false;
              }
            }
          }
        }
      }
    };

    var setupTypeNumber = function(test) {

      var bits = QRUtil.getBCHTypeNumber(_typeNumber);

      for (var i = 0; i < 18; i += 1) {
        var mod = (!test && ( (bits >> i) & 1) == 1);
        _modules[Math.floor(i / 3)][i % 3 + _moduleCount - 8 - 3] = mod;
      }

      for (var i = 0; i < 18; i += 1) {
        var mod = (!test && ( (bits >> i) & 1) == 1);
        _modules[i % 3 + _moduleCount - 8 - 3][Math.floor(i / 3)] = mod;
      }
    };

    var setupTypeInfo = function(test, maskPattern) {

      var data = (_errorCorrectionLevel << 3) | maskPattern;
      var bits = QRUtil.getBCHTypeInfo(data);

      // vertical
      for (var i = 0; i < 15; i += 1) {

        var mod = (!test && ( (bits >> i) & 1) == 1);

        if (i < 6) {
          _modules[i][8] = mod;
        } else if (i < 8) {
          _modules[i + 1][8] = mod;
        } else {
          _modules[_moduleCount - 15 + i][8] = mod;
        }
      }

      // horizontal
      for (var i = 0; i < 15; i += 1) {

        var mod = (!test && ( (bits >> i) & 1) == 1);

        if (i < 8) {
          _modules[8][_moduleCount - i - 1] = mod;
        } else if (i < 9) {
          _modules[8][15 - i - 1 + 1] = mod;
        } else {
          _modules[8][15 - i - 1] = mod;
        }
      }

      // fixed module
      _modules[_moduleCount - 8][8] = (!test);
    };

    var mapData = function(data, maskPattern) {

      var inc = -1;
      var row = _moduleCount - 1;
      var bitIndex = 7;
      var byteIndex = 0;
      var maskFunc = QRUtil.getMaskFunction(maskPattern);

      for (var col = _moduleCount - 1; col > 0; col -= 2) {

        if (col == 6) col -= 1;

        while (true) {

          for (var c = 0; c < 2; c += 1) {

            if (_modules[row][col - c] == null) {

              var dark = false;

              if (byteIndex < data.length) {
                dark = ( ( (data[byteIndex] >>> bitIndex) & 1) == 1);
              }

              var mask = maskFunc(row, col - c);

              if (mask) {
                dark = !dark;
              }

              _modules[row][col - c] = dark;
              bitIndex -= 1;

              if (bitIndex == -1) {
                byteIndex += 1;
                bitIndex = 7;
              }
            }
          }

          row += inc;

          if (row < 0 || _moduleCount <= row) {
            row -= inc;
            inc = -inc;
            break;
          }
        }
      }
    };

    var createBytes = function(buffer, rsBlocks) {

      var offset = 0;

      var maxDcCount = 0;
      var maxEcCount = 0;

      var dcdata = new Array(rsBlocks.length);
      var ecdata = new Array(rsBlocks.length);

      for (var r = 0; r < rsBlocks.length; r += 1) {

        var dcCount = rsBlocks[r].dataCount;
        var ecCount = rsBlocks[r].totalCount - dcCount;

        maxDcCount = Math.max(maxDcCount, dcCount);
        maxEcCount = Math.max(maxEcCount, ecCount);

        dcdata[r] = new Array(dcCount);

        for (var i = 0; i < dcdata[r].length; i += 1) {
          dcdata[r][i] = 0xff & buffer.getBuffer()[i + offset];
        }
        offset += dcCount;

        var rsPoly = QRUtil.getErrorCorrectPolynomial(ecCount);
        var rawPoly = qrPolynomial(dcdata[r], rsPoly.getLength() - 1);

        var modPoly = rawPoly.mod(rsPoly);
        ecdata[r] = new Array(rsPoly.getLength() - 1);
        for (var i = 0; i < ecdata[r].length; i += 1) {
          var modIndex = i + modPoly.getLength() - ecdata[r].length;
          ecdata[r][i] = (modIndex >= 0)? modPoly.getAt(modIndex) : 0;
        }
      }

      var totalCodeCount = 0;
      for (var i = 0; i < rsBlocks.length; i += 1) {
        totalCodeCount += rsBlocks[i].totalCount;
      }

      var data = new Array(totalCodeCount);
      var index = 0;

      for (var i = 0; i < maxDcCount; i += 1) {
        for (var r = 0; r < rsBlocks.length; r += 1) {
          if (i < dcdata[r].length) {
            data[index] = dcdata[r][i];
            index += 1;
          }
        }
      }

      for (var i = 0; i < maxEcCount; i += 1) {
        for (var r = 0; r < rsBlocks.length; r += 1) {
          if (i < ecdata[r].length) {
            data[index] = ecdata[r][i];
            index += 1;
          }
        }
      }

      return data;
    };

    var createData = function(typeNumber, errorCorrectionLevel, dataList) {

      var rsBlocks = QRRSBlock.getRSBlocks(typeNumber, errorCorrectionLevel);

      var buffer = qrBitBuffer();

      for (var i = 0; i < dataList.length; i += 1) {
        var data = dataList[i];
        buffer.put(data.getMode(), 4);
        buffer.put(data.getLength(), QRUtil.getLengthInBits(data.getMode(), typeNumber) );
        data.write(buffer);
      }

      // calc num max data.
      var totalDataCount = 0;
      for (var i = 0; i < rsBlocks.length; i += 1) {
        totalDataCount += rsBlocks[i].dataCount;
      }

      if (buffer.getLengthInBits() > totalDataCount * 8) {
        throw 'code length overflow. ('
          + buffer.getLengthInBits()
          + '>'
          + totalDataCount * 8
          + ')';
      }

      // end code
      if (buffer.getLengthInBits() + 4 <= totalDataCount * 8) {
        buffer.put(0, 4);
      }

      // padding
      while (buffer.getLengthInBits() % 8 != 0) {
        buffer.putBit(false);
      }

      // padding
      while (true) {

        if (buffer.getLengthInBits() >= totalDataCount * 8) {
          break;
        }
        buffer.put(PAD0, 8);

        if (buffer.getLengthInBits() >= totalDataCount * 8) {
          break;
        }
        buffer.put(PAD1, 8);
      }

      return createBytes(buffer, rsBlocks);
    };

    _this.addData = function(data, mode) {

      mode = mode || 'Byte';

      var newData = null;

      switch(mode) {
      case 'Numeric' :
        newData = qrNumber(data);
        break;
      case 'Alphanumeric' :
        newData = qrAlphaNum(data);
        break;
      case 'Byte' :
        newData = qr8BitByte(data);
        break;
      case 'Kanji' :
        newData = qrKanji(data);
        break;
      default :
        throw 'mode:' + mode;
      }

      _dataList.push(newData);
      _dataCache = null;
    };

    _this.isDark = function(row, col) {
      if (row < 0 || _moduleCount <= row || col < 0 || _moduleCount <= col) {
        throw row + ',' + col;
      }
      return _modules[row][col];
    };

    _this.getModuleCount = function() {
      return _moduleCount;
    };

    _this.make = function() {
      if (_typeNumber < 1) {
        var typeNumber = 1;

        for (; typeNumber < 40; typeNumber++) {
          var rsBlocks = QRRSBlock.getRSBlocks(typeNumber, _errorCorrectionLevel);
          var buffer = qrBitBuffer();

          for (var i = 0; i < _dataList.length; i++) {
            var data = _dataList[i];
            buffer.put(data.getMode(), 4);
            buffer.put(data.getLength(), QRUtil.getLengthInBits(data.getMode(), typeNumber) );
            data.write(buffer);
          }

          var totalDataCount = 0;
          for (var i = 0; i < rsBlocks.length; i++) {
            totalDataCount += rsBlocks[i].dataCount;
          }

          if (buffer.getLengthInBits() <= totalDataCount * 8) {
            break;
          }
        }

        _typeNumber = typeNumber;
      }

      makeImpl(false, getBestMaskPattern() );
    };

    _this.createTableTag = function(cellSize, margin) {

      cellSize = cellSize || 2;
      margin = (typeof margin == 'undefined')? cellSize * 4 : margin;

      var qrHtml = '';

      qrHtml += '<table style="';
      qrHtml += ' border-width: 0px; border-style: none;';
      qrHtml += ' border-collapse: collapse;';
      qrHtml += ' padding: 0px; margin: ' + margin + 'px;';
      qrHtml += '">';
      qrHtml += '<tbody>';

      for (var r = 0; r < _this.getModuleCount(); r += 1) {

        qrHtml += '<tr>';

        for (var c = 0; c < _this.getModuleCount(); c += 1) {
          qrHtml += '<td style="';
          qrHtml += ' border-width: 0px; border-style: none;';
          qrHtml += ' border-collapse: collapse;';
          qrHtml += ' padding: 0px; margin: 0px;';
          qrHtml += ' width: ' + cellSize + 'px;';
          qrHtml += ' height: ' + cellSize + 'px;';
          qrHtml += ' background-color: ';
          qrHtml += _this.isDark(r, c)? '#000000' : '#ffffff';
          qrHtml += ';';
          qrHtml += '"/>';
        }

        qrHtml += '</tr>';
      }

      qrHtml += '</tbody>';
      qrHtml += '</table>';

      return qrHtml;
    };

    _this.createSvgTag = function(cellSize, margin, alt, title) {

      var opts = {};
      if (typeof arguments[0] == 'object') {
        // Called by options.
        opts = arguments[0];
        // overwrite cellSize and margin.
        cellSize = opts.cellSize;
        margin = opts.margin;
        alt = opts.alt;
        title = opts.title;
      }

      cellSize = cellSize || 2;
      margin = (typeof margin == 'undefined')? cellSize * 4 : margin;

      // Compose alt property surrogate
      alt = (typeof alt === 'string') ? {text: alt} : alt || {};
      alt.text = alt.text || null;
      alt.id = (alt.text) ? alt.id || 'qrcode-description' : null;

      // Compose title property surrogate
      title = (typeof title === 'string') ? {text: title} : title || {};
      title.text = title.text || null;
      title.id = (title.text) ? title.id || 'qrcode-title' : null;

      var size = _this.getModuleCount() * cellSize + margin * 2;
      var c, mc, r, mr, qrSvg='', rect;

      rect = 'l' + cellSize + ',0 0,' + cellSize +
        ' -' + cellSize + ',0 0,-' + cellSize + 'z ';

      qrSvg += '<svg version="1.1" xmlns="http://www.w3.org/2000/svg"';
      qrSvg += !opts.scalable ? ' width="' + size + 'px" height="' + size + 'px"' : '';
      qrSvg += ' viewBox="0 0 ' + size + ' ' + size + '" ';
      qrSvg += ' preserveAspectRatio="xMinYMin meet"';
      qrSvg += (title.text || alt.text) ? ' role="img" aria-labelledby="' +
          escapeXml([title.id, alt.id].join(' ').trim() ) + '"' : '';
      qrSvg += '>';
      qrSvg += (title.text) ? '<title id="' + escapeXml(title.id) + '">' +
          escapeXml(title.text) + '</title>' : '';
      qrSvg += (alt.text) ? '<description id="' + escapeXml(alt.id) + '">' +
          escapeXml(alt.text) + '</description>' : '';
      qrSvg += '<rect width="100%" height="100%" fill="white" cx="0" cy="0"/>';
      qrSvg += '<path d="';

      for (r = 0; r < _this.getModuleCount(); r += 1) {
        mr = r * cellSize + margin;
        for (c = 0; c < _this.getModuleCount(); c += 1) {
          if (_this.isDark(r, c) ) {
            mc = c*cellSize+margin;
            qrSvg += 'M' + mc + ',' + mr + rect;
          }
        }
      }

      qrSvg += '" stroke="transparent" fill="black"/>';
      qrSvg += '</svg>';

      return qrSvg;
    };

    _this.createDataURL = function(cellSize, margin) {

      cellSize = cellSize || 2;
      margin = (typeof margin == 'undefined')? cellSize * 4 : margin;

      var size = _this.getModuleCount() * cellSize + margin * 2;
      var min = margin;
      var max = size - margin;

      return createDataURL(size, size, function(x, y) {
        if (min <= x && x < max && min <= y && y < max) {
          var c = Math.floor( (x - min) / cellSize);
          var r = Math.floor( (y - min) / cellSize);
          return _this.isDark(r, c)? 0 : 1;
        } else {
          return 1;
        }
      } );
    };

    _this.createImgTag = function(cellSize, margin, alt) {

      cellSize = cellSize || 2;
      margin = (typeof margin == 'undefined')? cellSize * 4 : margin;

      var size = _this.getModuleCount() * cellSize + margin * 2;

      var img = '';
      img += '<img';
      img += '\u0020src="';
      img += _this.createDataURL(cellSize, margin);
      img += '"';
      img += '\u0020width="';
      img += size;
      img += '"';
      img += '\u0020height="';
      img += size;
      img += '"';
      if (alt) {
        img += '\u0020alt="';
        img += escapeXml(alt);
        img += '"';
      }
      img += '/>';

      return img;
    };

    var escapeXml = function(s) {
      var escaped = '';
      for (var i = 0; i < s.length; i += 1) {
        var c = s.charAt(i);
        switch(c) {
        case '<': escaped += '&lt;'; break;
        case '>': escaped += '&gt;'; break;
        case '&': escaped += '&amp;'; break;
        case '"': escaped += '&quot;'; break;
        default : escaped += c; break;
        }
      }
      return escaped;
    };

    var _createHalfASCII = function(margin) {
      var cellSize = 1;
      margin = (typeof margin == 'undefined')? cellSize * 2 : margin;

      var size = _this.getModuleCount() * cellSize + margin * 2;
      var min = margin;
      var max = size - margin;

      var y, x, r1, r2, p;

      var blocks = {
        '██': '█',
        '█ ': '▀',
        ' █': '▄',
        '  ': ' '
      };

      var blocksLastLineNoMargin = {
        '██': '▀',
        '█ ': '▀',
        ' █': ' ',
        '  ': ' '
      };

      var ascii = '';
      for (y = 0; y < size; y += 2) {
        r1 = Math.floor((y - min) / cellSize);
        r2 = Math.floor((y + 1 - min) / cellSize);
        for (x = 0; x < size; x += 1) {
          p = '█';

          if (min <= x && x < max && min <= y && y < max && _this.isDark(r1, Math.floor((x - min) / cellSize))) {
            p = ' ';
          }

          if (min <= x && x < max && min <= y+1 && y+1 < max && _this.isDark(r2, Math.floor((x - min) / cellSize))) {
            p += ' ';
          }
          else {
            p += '█';
          }

          // Output 2 characters per pixel, to create full square. 1 character per pixels gives only half width of square.
          ascii += (margin < 1 && y+1 >= max) ? blocksLastLineNoMargin[p] : blocks[p];
        }

        ascii += '\n';
      }

      if (size % 2 && margin > 0) {
        return ascii.substring(0, ascii.length - size - 1) + Array(size+1).join('▀');
      }

      return ascii.substring(0, ascii.length-1);
    };

    _this.createASCII = function(cellSize, margin) {
      cellSize = cellSize || 1;

      if (cellSize < 2) {
        return _createHalfASCII(margin);
      }

      cellSize -= 1;
      margin = (typeof margin == 'undefined')? cellSize * 2 : margin;

      var size = _this.getModuleCount() * cellSize + margin * 2;
      var min = margin;
      var max = size - margin;

      var y, x, r, p;

      var white = Array(cellSize+1).join('██');
      var black = Array(cellSize+1).join('  ');

      var ascii = '';
      var line = '';
      for (y = 0; y < size; y += 1) {
        r = Math.floor( (y - min) / cellSize);
        line = '';
        for (x = 0; x < size; x += 1) {
          p = 1;

          if (min <= x && x < max && min <= y && y < max && _this.isDark(r, Math.floor((x - min) / cellSize))) {
            p = 0;
          }

          // Output 2 characters per pixel, to create full square. 1 character per pixels gives only half width of square.
          line += p ? white : black;
        }

        for (r = 0; r < cellSize; r += 1) {
          ascii += line + '\n';
        }
      }

      return ascii.substring(0, ascii.length-1);
    };

    _this.renderTo2dContext = function(context, cellSize) {
      cellSize = cellSize || 2;
      var length = _this.getModuleCount();
      for (var row = 0; row < length; row++) {
        for (var col = 0; col < length; col++) {
          context.fillStyle = _this.isDark(row, col) ? 'black' : 'white';
          context.fillRect(row * cellSize, col * cellSize, cellSize, cellSize);
        }
      }
    }

    return _this;
  };

  //---------------------------------------------------------------------
  // qrcode.stringToBytes
  //---------------------------------------------------------------------

  qrcode.stringToBytesFuncs = {
    'default' : function(s) {
      var bytes = [];
      for (var i = 0; i < s.length; i += 1) {
        var c = s.charCodeAt(i);
        bytes.push(c & 0xff);
      }
      return bytes;
    }
  };

  qrcode.stringToBytes = qrcode.stringToBytesFuncs['default'];

  //---------------------------------------------------------------------
  // qrcode.createStringToBytes
  //---------------------------------------------------------------------

  /**
   * @param unicodeData base64 string of byte array.
   * [16bit Unicode],[16bit Bytes], ...
   * @param numChars
   */
  qrcode.createStringToBytes = function(unicodeData, numChars) {

    // create conversion map.

    var unicodeMap = function() {

      var bin = base64DecodeInputStream(unicodeData);
      var read = function() {
        var b = bin.read();
        if (b == -1) throw 'eof';
        return b;
      };

      var count = 0;
      var unicodeMap = {};
      while (true) {
        var b0 = bin.read();
        if (b0 == -1) break;
        var b1 = read();
        var b2 = read();
        var b3 = read();
        var k = String.fromCharCode( (b0 << 8) | b1);
        var v = (b2 << 8) | b3;
        unicodeMap[k] = v;
        count += 1;
      }
      if (count != numChars) {
        throw count + ' != ' + numChars;
      }

      return unicodeMap;
    }();

    var unknownChar = '?'.charCodeAt(0);

    return function(s) {
      var bytes = [];
      for (var i = 0; i < s.length; i += 1) {
        var c = s.charCodeAt(i);
        if (c < 128) {
          bytes.push(c);
        } else {
          var b = unicodeMap[s.charAt(i)];
          if (typeof b == 'number') {
            if ( (b & 0xff) == b) {
              // 1byte
              bytes.push(b);
            } else {
              // 2bytes
              bytes.push(b >>> 8);
              bytes.push(b & 0xff);
            }
          } else {
            bytes.push(unknownChar);
          }
        }
      }
      return bytes;
    };
  };

  //---------------------------------------------------------------------
  // QRMode
  //---------------------------------------------------------------------

  var QRMode = {
    MODE_NUMBER :    1 << 0,
    MODE_ALPHA_NUM : 1 << 1,
    MODE_8BIT_BYTE : 1 << 2,
    MODE_KANJI :     1 << 3
  };

  //---------------------------------------------------------------------
  // QRErrorCorrectionLevel
  //---------------------------------------------------------------------

  var QRErrorCorrectionLevel = {
    L : 1,
    M : 0,
    Q : 3,
    H : 2
  };

  //---------------------------------------------------------------------
  // QRMaskPattern
  //---------------------------------------------------------------------

  var QRMaskPattern = {
    PATTERN000 : 0,
    PATTERN001 : 1,
    PATTERN010 : 2,
    PATTERN011 : 3,
    PATTERN100 : 4,
    PATTERN101 : 5,
    PATTERN110 : 6,
    PATTERN111 : 7
  };

  //---------------------------------------------------------------------
  // QRUtil
  //---------------------------------------------------------------------

  var QRUtil = function() {

    var PATTERN_POSITION_TABLE = [
      [],
      [6, 18],
      [6, 22],
      [6, 26],
      [6, 30],
      [6, 34],
      [6, 22, 38],
      [6, 24, 42],
      [6, 26, 46],
      [6, 28, 50],
      [6, 30, 54],
      [6, 32, 58],
      [6, 34, 62],
      [6, 26, 46, 66],
      [6, 26, 48, 70],
      [6, 26, 50, 74],
      [6, 30, 54, 78],
      [6, 30, 56, 82],
      [6, 30, 58, 86],
      [6, 34, 62, 90],
      [6, 28, 50, 72, 94],
      [6, 26, 50, 74, 98],
      [6, 30, 54, 78, 102],
      [6, 28, 54, 80, 106],
      [6, 32, 58, 84, 110],
      [6, 30, 58, 86, 114],
      [6, 34, 62, 90, 118],
      [6, 26, 50, 74, 98, 122],
      [6, 30, 54, 78, 102, 126],
      [6, 26, 52, 78, 104, 130],
      [6, 30, 56, 82, 108, 134],
      [6, 34, 60, 86, 112, 138],
      [6, 30, 58, 86, 114, 142],
      [6, 34, 62, 90, 118, 146],
      [6, 30, 54, 78, 102, 126, 150],
      [6, 24, 50, 76, 102, 128, 154],
      [6, 28, 54, 80, 106, 132, 158],
      [6, 32, 58, 84, 110, 136, 162],
      [6, 26, 54, 82, 110, 138, 166],
      [6, 30, 58, 86, 114, 142, 170]
    ];
    var G15 = (1 << 10) | (1 << 8) | (1 << 5) | (1 << 4) | (1 << 2) | (1 << 1) | (1 << 0);
    var G18 = (1 << 12) | (1 << 11) | (1 << 10) | (1 << 9) | (1 << 8) | (1 << 5) | (1 << 2) | (1 << 0);
    var G15_MASK = (1 << 14) | (1 << 12) | (1 << 10) | (1 << 4) | (1 << 1);

    var _this = {};

    var getBCHDigit = function(data) {
      var digit = 0;
      while (data != 0) {
        digit += 1;
        data >>>= 1;
      }
      return digit;
    };

    _this.getBCHTypeInfo = function(data) {
      var d = data << 10;
      while (getBCHDigit(d) - getBCHDigit(G15) >= 0) {
        d ^= (G15 << (getBCHDigit(d) - getBCHDigit(G15) ) );
      }
      return ( (data << 10) | d) ^ G15_MASK;
    };

    _this.getBCHTypeNumber = function(data) {
      var d = data << 12;
      while (getBCHDigit(d) - getBCHDigit(G18) >= 0) {
        d ^= (G18 << (getBCHDigit(d) - getBCHDigit(G18) ) );
      }
      return (data << 12) | d;
    };

    _this.getPatternPosition = function(typeNumber) {
      return PATTERN_POSITION_TABLE[typeNumber - 1];
    };

    _this.getMaskFunction = function(maskPattern) {

      switch (maskPattern) {

      case QRMaskPattern.PATTERN000 :
        return function(i, j) { return (i + j) % 2 == 0; };
      case QRMaskPattern.PATTERN001 :
        return function(i, j) { return i % 2 == 0; };
      case QRMaskPattern.PATTERN010 :
        return function(i, j) { return j % 3 == 0; };
      case QRMaskPattern.PATTERN011 :
        return function(i, j) { return (i + j) % 3 == 0; };
      case QRMaskPattern.PATTERN100 :
        return function(i, j) { return (Math.floor(i / 2) + Math.floor(j / 3) ) % 2 == 0; };
      case QRMaskPattern.PATTERN101 :
        return function(i, j) { return (i * j) % 2 + (i * j) % 3 == 0; };
      case QRMaskPattern.PATTERN110 :
        return function(i, j) { return ( (i * j) % 2 + (i * j) % 3) % 2 == 0; };
      case QRMaskPattern.PATTERN111 :
        return function(i, j) { return ( (i * j) % 3 + (i + j) % 2) % 2 == 0; };

      default :
        throw 'bad maskPattern:' + maskPattern;
      }
    };

    _this.getErrorCorrectPolynomial = function(errorCorrectLength) {
      var a = qrPolynomial([1], 0);
      for (var i = 0; i < errorCorrectLength; i += 1) {
        a = a.multiply(qrPolynomial([1, QRMath.gexp(i)], 0) );
      }
      return a;
    };

    _this.getLengthInBits = function(mode, type) {

      if (1 <= type && type < 10) {

        // 1 - 9

        switch(mode) {
        case QRMode.MODE_NUMBER    : return 10;
        case QRMode.MODE_ALPHA_NUM : return 9;
        case QRMode.MODE_8BIT_BYTE : return 8;
        case QRMode.MODE_KANJI     : return 8;
        default :
          throw 'mode:' + mode;
        }

      } else if (type < 27) {

        // 10 - 26

        switch(mode) {
        case QRMode.MODE_NUMBER    : return 12;
        case QRMode.MODE_ALPHA_NUM : return 11;
        case QRMode.MODE_8BIT_BYTE : return 16;
        case QRMode.MODE_KANJI     : return 10;
        default :
          throw 'mode:' + mode;
        }

      } else if (type < 41) {

        // 27 - 40

        switch(mode) {
        case QRMode.MODE_NUMBER    : return 14;
        case QRMode.MODE_ALPHA_NUM : return 13;
        case QRMode.MODE_8BIT_BYTE : return 16;
        case QRMode.MODE_KANJI     : return 12;
        default :
          throw 'mode:' + mode;
        }

      } else {
        throw 'type:' + type;
      }
    };

    _this.getLostPoint = function(qrcode) {

      var moduleCount = qrcode.getModuleCount();

      var lostPoint = 0;

      // LEVEL1

      for (var row = 0; row < moduleCount; row += 1) {
        for (var col = 0; col < moduleCount; col += 1) {

          var sameCount = 0;
          var dark = qrcode.isDark(row, col);

          for (var r = -1; r <= 1; r += 1) {

            if (row + r < 0 || moduleCount <= row + r) {
              continue;
            }

            for (var c = -1; c <= 1; c += 1) {

              if (col + c < 0 || moduleCount <= col + c) {
                continue;
              }

              if (r == 0 && c == 0) {
                continue;
              }

              if (dark == qrcode.isDark(row + r, col + c) ) {
                sameCount += 1;
              }
            }
          }

          if (sameCount > 5) {
            lostPoint += (3 + sameCount - 5);
          }
        }
      };

      // LEVEL2

      for (var row = 0; row < moduleCount - 1; row += 1) {
        for (var col = 0; col < moduleCount - 1; col += 1) {
          var count = 0;
          if (qrcode.isDark(row, col) ) count += 1;
          if (qrcode.isDark(row + 1, col) ) count += 1;
          if (qrcode.isDark(row, col + 1) ) count += 1;
          if (qrcode.isDark(row + 1, col + 1) ) count += 1;
          if (count == 0 || count == 4) {
            lostPoint += 3;
          }
        }
      }

      // LEVEL3

      for (var row = 0; row < moduleCount; row += 1) {
        for (var col = 0; col < moduleCount - 6; col += 1) {
          if (qrcode.isDark(row, col)
              && !qrcode.isDark(row, col + 1)
              &&  qrcode.isDark(row, col + 2)
              &&  qrcode.isDark(row, col + 3)
              &&  qrcode.isDark(row, col + 4)
              && !qrcode.isDark(row, col + 5)
              &&  qrcode.isDark(row, col + 6) ) {
            lostPoint += 40;
          }
        }
      }

      for (var col = 0; col < moduleCount; col += 1) {
        for (var row = 0; row < moduleCount - 6; row += 1) {
          if (qrcode.isDark(row, col)
              && !qrcode.isDark(row + 1, col)
              &&  qrcode.isDark(row + 2, col)
              &&  qrcode.isDark(row + 3, col)
              &&  qrcode.isDark(row + 4, col)
              && !qrcode.isDark(row + 5, col)
              &&  qrcode.isDark(row + 6, col) ) {
            lostPoint += 40;
          }
        }
      }

      // LEVEL4

      var darkCount = 0;

      for (var col = 0; col < moduleCount; col += 1) {
        for (var row = 0; row < moduleCount; row += 1) {
          if (qrcode.isDark(row, col) ) {
            darkCount += 1;
          }
        }
      }

      var ratio = Math.abs(100 * darkCount / moduleCount / moduleCount - 50) / 5;
      lostPoint += ratio * 10;

      return lostPoint;
    };

    return _this;
  }();

  //---------------------------------------------------------------------
  // QRMath
  //---------------------------------------------------------------------

  var QRMath = function() {

    var EXP_TABLE = new Array(256);
    var LOG_TABLE = new Array(256);

    // initialize tables
    for (var i = 0; i < 8; i += 1) {
      EXP_TABLE[i] = 1 << i;
    }
    for (var i = 8; i < 256; i += 1) {
      EXP_TABLE[i] = EXP_TABLE[i - 4]
        ^ EXP_TABLE[i - 5]
        ^ EXP_TABLE[i - 6]
        ^ EXP_TABLE[i - 8];
    }
    for (var i = 0; i < 255; i += 1) {
      LOG_TABLE[EXP_TABLE[i] ] = i;
    }

    var _this = {};

    _this.glog = function(n) {

      if (n < 1) {
        throw 'glog(' + n + ')';
      }

      return LOG_TABLE[n];
    };

    _this.gexp = function(n) {

      while (n < 0) {
        n += 255;
      }

      while (n >= 256) {
        n -= 255;
      }

      return EXP_TABLE[n];
    };

    return _this;
  }();

  //---------------------------------------------------------------------
  // qrPolynomial
  //---------------------------------------------------------------------

  function qrPolynomial(num, shift) {

    if (typeof num.length == 'undefined') {
      throw num.length + '/' + shift;
    }

    var _num = function() {
      var offset = 0;
      while (offset < num.length && num[offset] == 0) {
        offset += 1;
      }
      var _num = new Array(num.length - offset + shift);
      for (var i = 0; i < num.length - offset; i += 1) {
        _num[i] = num[i + offset];
      }
      return _num;
    }();

    var _this = {};

    _this.getAt = function(index) {
      return _num[index];
    };

    _this.getLength = function() {
      return _num.length;
    };

    _this.multiply = function(e) {

      var num = new Array(_this.getLength() + e.getLength() - 1);

      for (var i = 0; i < _this.getLength(); i += 1) {
        for (var j = 0; j < e.getLength(); j += 1) {
          num[i + j] ^= QRMath.gexp(QRMath.glog(_this.getAt(i) ) + QRMath.glog(e.getAt(j) ) );
        }
      }

      return qrPolynomial(num, 0);
    };

    _this.mod = function(e) {

      if (_this.getLength() - e.getLength() < 0) {
        return _this;
      }

      var ratio = QRMath.glog(_this.getAt(0) ) - QRMath.glog(e.getAt(0) );

      var num = new Array(_this.getLength() );
      for (var i = 0; i < _this.getLength(); i += 1) {
        num[i] = _this.getAt(i);
      }

      for (var i = 0; i < e.getLength(); i += 1) {
        num[i] ^= QRMath.gexp(QRMath.glog(e.getAt(i) ) + ratio);
      }

      // recursive call
      return qrPolynomial(num, 0).mod(e);
    };

    return _this;
  };

  //---------------------------------------------------------------------
  // QRRSBlock
  //---------------------------------------------------------------------

  var QRRSBlock = function() {

    var RS_BLOCK_TABLE = [

      // L
      // M
      // Q
      // H

      // 1
      [1, 26, 19],
      [1, 26, 16],
      [1, 26, 13],
      [1, 26, 9],

      // 2
      [1, 44, 34],
      [1, 44, 28],
      [1, 44, 22],
      [1, 44, 16],

      // 3
      [1, 70, 55],
      [1, 70, 44],
      [2, 35, 17],
      [2, 35, 13],

      // 4
      [1, 100, 80],
      [2, 50, 32],
      [2, 50, 24],
      [4, 25, 9],

      // 5
      [1, 134, 108],
      [2, 67, 43],
      [2, 33, 15, 2, 34, 16],
      [2, 33, 11, 2, 34, 12],

      // 6
      [2, 86, 68],
      [4, 43, 27],
      [4, 43, 19],
      [4, 43, 15],

      // 7
      [2, 98, 78],
      [4, 49, 31],
      [2, 32, 14, 4, 33, 15],
      [4, 39, 13, 1, 40, 14],

      // 8
      [2, 121, 97],
      [2, 60, 38, 2, 61, 39],
      [4, 40, 18, 2, 41, 19],
      [4, 40, 14, 2, 41, 15],

      // 9
      [2, 146, 116],
      [3, 58, 36, 2, 59, 37],
      [4, 36, 16, 4, 37, 17],
      [4, 36, 12, 4, 37, 13],

      // 10
      [2, 86, 68, 2, 87, 69],
      [4, 69, 43, 1, 70, 44],
      [6, 43, 19, 2, 44, 20],
      [6, 43, 15, 2, 44, 16],

      // 11
      [4, 101, 81],
      [1, 80, 50, 4, 81, 51],
      [4, 50, 22, 4, 51, 23],
      [3, 36, 12, 8, 37, 13],

      // 12
      [2, 116, 92, 2, 117, 93],
      [6, 58, 36, 2, 59, 37],
      [4, 46, 20, 6, 47, 21],
      [7, 42, 14, 4, 43, 15],

      // 13
      [4, 133, 107],
      [8, 59, 37, 1, 60, 38],
      [8, 44, 20, 4, 45, 21],
      [12, 33, 11, 4, 34, 12],

      // 14
      [3, 145, 115, 1, 146, 116],
      [4, 64, 40, 5, 65, 41],
      [11, 36, 16, 5, 37, 17],
      [11, 36, 12, 5, 37, 13],

      // 15
      [5, 109, 87, 1, 110, 88],
      [5, 65, 41, 5, 66, 42],
      [5, 54, 24, 7, 55, 25],
      [11, 36, 12, 7, 37, 13],

      // 16
      [5, 122, 98, 1, 123, 99],
      [7, 73, 45, 3, 74, 46],
      [15, 43, 19, 2, 44, 20],
      [3, 45, 15, 13, 46, 16],

      // 17
      [1, 135, 107, 5, 136, 108],
      [10, 74, 46, 1, 75, 47],
      [1, 50, 22, 15, 51, 23],
      [2, 42, 14, 17, 43, 15],

      // 18
      [5, 150, 120, 1, 151, 121],
      [9, 69, 43, 4, 70, 44],
      [17, 50, 22, 1, 51, 23],
      [2, 42, 14, 19, 43, 15],

      // 19
      [3, 141, 113, 4, 142, 114],
      [3, 70, 44, 11, 71, 45],
      [17, 47, 21, 4, 48, 22],
      [9, 39, 13, 16, 40, 14],

      // 20
      [3, 135, 107, 5, 136, 108],
      [3, 67, 41, 13, 68, 42],
      [15, 54, 24, 5, 55, 25],
      [15, 43, 15, 10, 44, 16],

      // 21
      [4, 144, 116, 4, 145, 117],
      [17, 68, 42],
      [17, 50, 22, 6, 51, 23],
      [19, 46, 16, 6, 47, 17],

      // 22
      [2, 139, 111, 7, 140, 112],
      [17, 74, 46],
      [7, 54, 24, 16, 55, 25],
      [34, 37, 13],

      // 23
      [4, 151, 121, 5, 152, 122],
      [4, 75, 47, 14, 76, 48],
      [11, 54, 24, 14, 55, 25],
      [16, 45, 15, 14, 46, 16],

      // 24
      [6, 147, 117, 4, 148, 118],
      [6, 73, 45, 14, 74, 46],
      [11, 54, 24, 16, 55, 25],
      [30, 46, 16, 2, 47, 17],

      // 25
      [8, 132, 106, 4, 133, 107],
      [8, 75, 47, 13, 76, 48],
      [7, 54, 24, 22, 55, 25],
      [22, 45, 15, 13, 46, 16],

      // 26
      [10, 142, 114, 2, 143, 115],
      [19, 74, 46, 4, 75, 47],
      [28, 50, 22, 6, 51, 23],
      [33, 46, 16, 4, 47, 17],

      // 27
      [8, 152, 122, 4, 153, 123],
      [22, 73, 45, 3, 74, 46],
      [8, 53, 23, 26, 54, 24],
      [12, 45, 15, 28, 46, 16],

      // 28
      [3, 147, 117, 10, 148, 118],
      [3, 73, 45, 23, 74, 46],
      [4, 54, 24, 31, 55, 25],
      [11, 45, 15, 31, 46, 16],

      // 29
      [7, 146, 116, 7, 147, 117],
      [21, 73, 45, 7, 74, 46],
      [1, 53, 23, 37, 54, 24],
      [19, 45, 15, 26, 46, 16],

      // 30
      [5, 145, 115, 10, 146, 116],
      [19, 75, 47, 10, 76, 48],
      [15, 54, 24, 25, 55, 25],
      [23, 45, 15, 25, 46, 16],

      // 31
      [13, 145, 115, 3, 146, 116],
      [2, 74, 46, 29, 75, 47],
      [42, 54, 24, 1, 55, 25],
      [23, 45, 15, 28, 46, 16],

      // 32
      [17, 145, 115],
      [10, 74, 46, 23, 75, 47],
      [10, 54, 24, 35, 55, 25],
      [19, 45, 15, 35, 46, 16],

      // 33
      [17, 145, 115, 1, 146, 116],
      [14, 74, 46, 21, 75, 47],
      [29, 54, 24, 19, 55, 25],
      [11, 45, 15, 46, 46, 16],

      // 34
      [13, 145, 115, 6, 146, 116],
      [14, 74, 46, 23, 75, 47],
      [44, 54, 24, 7, 55, 25],
      [59, 46, 16, 1, 47, 17],

      // 35
      [12, 151, 121, 7, 152, 122],
      [12, 75, 47, 26, 76, 48],
      [39, 54, 24, 14, 55, 25],
      [22, 45, 15, 41, 46, 16],

      // 36
      [6, 151, 121, 14, 152, 122],
      [6, 75, 47, 34, 76, 48],
      [46, 54, 24, 10, 55, 25],
      [2, 45, 15, 64, 46, 16],

      // 37
      [17, 152, 122, 4, 153, 123],
      [29, 74, 46, 14, 75, 47],
      [49, 54, 24, 10, 55, 25],
      [24, 45, 15, 46, 46, 16],

      // 38
      [4, 152, 122, 18, 153, 123],
      [13, 74, 46, 32, 75, 47],
      [48, 54, 24, 14, 55, 25],
      [42, 45, 15, 32, 46, 16],

      // 39
      [20, 147, 117, 4, 148, 118],
      [40, 75, 47, 7, 76, 48],
      [43, 54, 24, 22, 55, 25],
      [10, 45, 15, 67, 46, 16],

      // 40
      [19, 148, 118, 6, 149, 119],
      [18, 75, 47, 31, 76, 48],
      [34, 54, 24, 34, 55, 25],
      [20, 45, 15, 61, 46, 16]
    ];

    var qrRSBlock = function(totalCount, dataCount) {
      var _this = {};
      _this.totalCount = totalCount;
      _this.dataCount = dataCount;
      return _this;
    };

    var _this = {};

    var getRsBlockTable = function(typeNumber, errorCorrectionLevel) {

      switch(errorCorrectionLevel) {
      case QRErrorCorrectionLevel.L :
        return RS_BLOCK_TABLE[(typeNumber - 1) * 4 + 0];
      case QRErrorCorrectionLevel.M :
        return RS_BLOCK_TABLE[(typeNumber - 1) * 4 + 1];
      case QRErrorCorrectionLevel.Q :
        return RS_BLOCK_TABLE[(typeNumber - 1) * 4 + 2];
      case QRErrorCorrectionLevel.H :
        return RS_BLOCK_TABLE[(typeNumber - 1) * 4 + 3];
      default :
        return undefined;
      }
    };

    _this.getRSBlocks = function(typeNumber, errorCorrectionLevel) {

      var rsBlock = getRsBlockTable(typeNumber, errorCorrectionLevel);

      if (typeof rsBlock == 'undefined') {
        throw 'bad rs block @ typeNumber:' + typeNumber +
            '/errorCorrectionLevel:' + errorCorrectionLevel;
      }

      var length = rsBlock.length / 3;

      var list = [];

      for (var i = 0; i < length; i += 1) {

        var count = rsBlock[i * 3 + 0];
        var totalCount = rsBlock[i * 3 + 1];
        var dataCount = rsBlock[i * 3 + 2];

        for (var j = 0; j < count; j += 1) {
          list.push(qrRSBlock(totalCount, dataCount) );
        }
      }

      return list;
    };

    return _this;
  }();

  //---------------------------------------------------------------------
  // qrBitBuffer
  //---------------------------------------------------------------------

  var qrBitBuffer = function() {

    var _buffer = [];
    var _length = 0;

    var _this = {};

    _this.getBuffer = function() {
      return _buffer;
    };

    _this.getAt = function(index) {
      var bufIndex = Math.floor(index / 8);
      return ( (_buffer[bufIndex] >>> (7 - index % 8) ) & 1) == 1;
    };

    _this.put = function(num, length) {
      for (var i = 0; i < length; i += 1) {
        _this.putBit( ( (num >>> (length - i - 1) ) & 1) == 1);
      }
    };

    _this.getLengthInBits = function() {
      return _length;
    };

    _this.putBit = function(bit) {

      var bufIndex = Math.floor(_length / 8);
      if (_buffer.length <= bufIndex) {
        _buffer.push(0);
      }

      if (bit) {
        _buffer[bufIndex] |= (0x80 >>> (_length % 8) );
      }

      _length += 1;
    };

    return _this;
  };

  //---------------------------------------------------------------------
  // qrNumber
  //---------------------------------------------------------------------

  var qrNumber = function(data) {

    var _mode = QRMode.MODE_NUMBER;
    var _data = data;

    var _this = {};

    _this.getMode = function() {
      return _mode;
    };

    _this.getLength = function(buffer) {
      return _data.length;
    };

    _this.write = function(buffer) {

      var data = _data;

      var i = 0;

      while (i + 2 < data.length) {
        buffer.put(strToNum(data.substring(i, i + 3) ), 10);
        i += 3;
      }

      if (i < data.length) {
        if (data.length - i == 1) {
          buffer.put(strToNum(data.substring(i, i + 1) ), 4);
        } else if (data.length - i == 2) {
          buffer.put(strToNum(data.substring(i, i + 2) ), 7);
        }
      }
    };

    var strToNum = function(s) {
      var num = 0;
      for (var i = 0; i < s.length; i += 1) {
        num = num * 10 + chatToNum(s.charAt(i) );
      }
      return num;
    };

    var chatToNum = function(c) {
      if ('0' <= c && c <= '9') {
        return c.charCodeAt(0) - '0'.charCodeAt(0);
      }
      throw 'illegal char :' + c;
    };

    return _this;
  };

  //---------------------------------------------------------------------
  // qrAlphaNum
  //---------------------------------------------------------------------

  var qrAlphaNum = function(data) {

    var _mode = QRMode.MODE_ALPHA_NUM;
    var _data = data;

    var _this = {};

    _this.getMode = function() {
      return _mode;
    };

    _this.getLength = function(buffer) {
      return _data.length;
    };

    _this.write = function(buffer) {

      var s = _data;

      var i = 0;

      while (i + 1 < s.length) {
        buffer.put(
          getCode(s.charAt(i) ) * 45 +
          getCode(s.charAt(i + 1) ), 11);
        i += 2;
      }

      if (i < s.length) {
        buffer.put(getCode(s.charAt(i) ), 6);
      }
    };

    var getCode = function(c) {

      if ('0' <= c && c <= '9') {
        return c.charCodeAt(0) - '0'.charCodeAt(0);
      } else if ('A' <= c && c <= 'Z') {
        return c.charCodeAt(0) - 'A'.charCodeAt(0) + 10;
      } else {
        switch (c) {
        case ' ' : return 36;
        case '$' : return 37;
        case '%' : return 38;
        case '*' : return 39;
        case '+' : return 40;
        case '-' : return 41;
        case '.' : return 42;
        case '/' : return 43;
        case ':' : return 44;
        default :
          throw 'illegal char :' + c;
        }
      }
    };

    return _this;
  };

  //---------------------------------------------------------------------
  // qr8BitByte
  //---------------------------------------------------------------------

  var qr8BitByte = function(data) {

    var _mode = QRMode.MODE_8BIT_BYTE;
    var _data = data;
    var _bytes = qrcode.stringToBytes(data);

    var _this = {};

    _this.getMode = function() {
      return _mode;
    };

    _this.getLength = function(buffer) {
      return _bytes.length;
    };

    _this.write = function(buffer) {
      for (var i = 0; i < _bytes.length; i += 1) {
        buffer.put(_bytes[i], 8);
      }
    };

    return _this;
  };

  //---------------------------------------------------------------------
  // qrKanji
  //---------------------------------------------------------------------

  var qrKanji = function(data) {

    var _mode = QRMode.MODE_KANJI;
    var _data = data;

    var stringToBytes = qrcode.stringToBytesFuncs['SJIS'];
    if (!stringToBytes) {
      throw 'sjis not supported.';
    }
    !function(c, code) {
      // self test for sjis support.
      var test = stringToBytes(c);
      if (test.length != 2 || ( (test[0] << 8) | test[1]) != code) {
        throw 'sjis not supported.';
      }
    }('\u53cb', 0x9746);

    var _bytes = stringToBytes(data);

    var _this = {};

    _this.getMode = function() {
      return _mode;
    };

    _this.getLength = function(buffer) {
      return ~~(_bytes.length / 2);
    };

    _this.write = function(buffer) {

      var data = _bytes;

      var i = 0;

      while (i + 1 < data.length) {

        var c = ( (0xff & data[i]) << 8) | (0xff & data[i + 1]);

        if (0x8140 <= c && c <= 0x9FFC) {
          c -= 0x8140;
        } else if (0xE040 <= c && c <= 0xEBBF) {
          c -= 0xC140;
        } else {
          throw 'illegal char at ' + (i + 1) + '/' + c;
        }

        c = ( (c >>> 8) & 0xff) * 0xC0 + (c & 0xff);

        buffer.put(c, 13);

        i += 2;
      }

      if (i < data.length) {
        throw 'illegal char at ' + (i + 1);
      }
    };

    return _this;
  };

  //=====================================================================
  // GIF Support etc.
  //

  //---------------------------------------------------------------------
  // byteArrayOutputStream
  //---------------------------------------------------------------------

  var byteArrayOutputStream = function() {

    var _bytes = [];

    var _this = {};

    _this.writeByte = function(b) {
      _bytes.push(b & 0xff);
    };

    _this.writeShort = function(i) {
      _this.writeByte(i);
      _this.writeByte(i >>> 8);
    };

    _this.writeBytes = function(b, off, len) {
      off = off || 0;
      len = len || b.length;
      for (var i = 0; i < len; i += 1) {
        _this.writeByte(b[i + off]);
      }
    };

    _this.writeString = function(s) {
      for (var i = 0; i < s.length; i += 1) {
        _this.writeByte(s.charCodeAt(i) );
      }
    };

    _this.toByteArray = function() {
      return _bytes;
    };

    _this.toString = function() {
      var s = '';
      s += '[';
      for (var i = 0; i < _bytes.length; i += 1) {
        if (i > 0) {
          s += ',';
        }
        s += _bytes[i];
      }
      s += ']';
      return s;
    };

    return _this;
  };

  //---------------------------------------------------------------------
  // base64EncodeOutputStream
  //---------------------------------------------------------------------

  var base64EncodeOutputStream = function() {

    var _buffer = 0;
    var _buflen = 0;
    var _length = 0;
    var _base64 = '';

    var _this = {};

    var writeEncoded = function(b) {
      _base64 += String.fromCharCode(encode(b & 0x3f) );
    };

    var encode = function(n) {
      if (n < 0) {
        // error.
      } else if (n < 26) {
        return 0x41 + n;
      } else if (n < 52) {
        return 0x61 + (n - 26);
      } else if (n < 62) {
        return 0x30 + (n - 52);
      } else if (n == 62) {
        return 0x2b;
      } else if (n == 63) {
        return 0x2f;
      }
      throw 'n:' + n;
    };

    _this.writeByte = function(n) {

      _buffer = (_buffer << 8) | (n & 0xff);
      _buflen += 8;
      _length += 1;

      while (_buflen >= 6) {
        writeEncoded(_buffer >>> (_buflen - 6) );
        _buflen -= 6;
      }
    };

    _this.flush = function() {

      if (_buflen > 0) {
        writeEncoded(_buffer << (6 - _buflen) );
        _buffer = 0;
        _buflen = 0;
      }

      if (_length % 3 != 0) {
        // padding
        var padlen = 3 - _length % 3;
        for (var i = 0; i < padlen; i += 1) {
          _base64 += '=';
        }
      }
    };

    _this.toString = function() {
      return _base64;
    };

    return _this;
  };

  //---------------------------------------------------------------------
  // base64DecodeInputStream
  //---------------------------------------------------------------------

  var base64DecodeInputStream = function(str) {

    var _str = str;
    var _pos = 0;
    var _buffer = 0;
    var _buflen = 0;

    var _this = {};

    _this.read = function() {

      while (_buflen < 8) {

        if (_pos >= _str.length) {
          if (_buflen == 0) {
            return -1;
          }
          throw 'unexpected end of file./' + _buflen;
        }

        var c = _str.charAt(_pos);
        _pos += 1;

        if (c == '=') {
          _buflen = 0;
          return -1;
        } else if (c.match(/^\s$/) ) {
          // ignore if whitespace.
          continue;
        }

        _buffer = (_buffer << 6) | decode(c.charCodeAt(0) );
        _buflen += 6;
      }

      var n = (_buffer >>> (_buflen - 8) ) & 0xff;
      _buflen -= 8;
      return n;
    };

    var decode = function(c) {
      if (0x41 <= c && c <= 0x5a) {
        return c - 0x41;
      } else if (0x61 <= c && c <= 0x7a) {
        return c - 0x61 + 26;
      } else if (0x30 <= c && c <= 0x39) {
        return c - 0x30 + 52;
      } else if (c == 0x2b) {
        return 62;
      } else if (c == 0x2f) {
        return 63;
      } else {
        throw 'c:' + c;
      }
    };

    return _this;
  };

  //---------------------------------------------------------------------
  // gifImage (B/W)
  //---------------------------------------------------------------------

  var gifImage = function(width, height) {

    var _width = width;
    var _height = height;
    var _data = new Array(width * height);

    var _this = {};

    _this.setPixel = function(x, y, pixel) {
      _data[y * _width + x] = pixel;
    };

    _this.write = function(out) {

      //---------------------------------
      // GIF Signature

      out.writeString('GIF87a');

      //---------------------------------
      // Screen Descriptor

      out.writeShort(_width);
      out.writeShort(_height);

      out.writeByte(0x80); // 2bit
      out.writeByte(0);
      out.writeByte(0);

      //---------------------------------
      // Global Color Map

      // black
      out.writeByte(0x00);
      out.writeByte(0x00);
      out.writeByte(0x00);

      // white
      out.writeByte(0xff);
      out.writeByte(0xff);
      out.writeByte(0xff);

      //---------------------------------
      // Image Descriptor

      out.writeString(',');
      out.writeShort(0);
      out.writeShort(0);
      out.writeShort(_width);
      out.writeShort(_height);
      out.writeByte(0);

      //---------------------------------
      // Local Color Map

      //---------------------------------
      // Raster Data

      var lzwMinCodeSize = 2;
      var raster = getLZWRaster(lzwMinCodeSize);

      out.writeByte(lzwMinCodeSize);

      var offset = 0;

      while (raster.length - offset > 255) {
        out.writeByte(255);
        out.writeBytes(raster, offset, 255);
        offset += 255;
      }

      out.writeByte(raster.length - offset);
      out.writeBytes(raster, offset, raster.length - offset);
      out.writeByte(0x00);

      //---------------------------------
      // GIF Terminator
      out.writeString(';');
    };

    var bitOutputStream = function(out) {

      var _out = out;
      var _bitLength = 0;
      var _bitBuffer = 0;

      var _this = {};

      _this.write = function(data, length) {

        if ( (data >>> length) != 0) {
          throw 'length over';
        }

        while (_bitLength + length >= 8) {
          _out.writeByte(0xff & ( (data << _bitLength) | _bitBuffer) );
          length -= (8 - _bitLength);
          data >>>= (8 - _bitLength);
          _bitBuffer = 0;
          _bitLength = 0;
        }

        _bitBuffer = (data << _bitLength) | _bitBuffer;
        _bitLength = _bitLength + length;
      };

      _this.flush = function() {
        if (_bitLength > 0) {
          _out.writeByte(_bitBuffer);
        }
      };

      return _this;
    };

    var getLZWRaster = function(lzwMinCodeSize) {

      var clearCode = 1 << lzwMinCodeSize;
      var endCode = (1 << lzwMinCodeSize) + 1;
      var bitLength = lzwMinCodeSize + 1;

      // Setup LZWTable
      var table = lzwTable();

      for (var i = 0; i < clearCode; i += 1) {
        table.add(String.fromCharCode(i) );
      }
      table.add(String.fromCharCode(clearCode) );
      table.add(String.fromCharCode(endCode) );

      var byteOut = byteArrayOutputStream();
      var bitOut = bitOutputStream(byteOut);

      // clear code
      bitOut.write(clearCode, bitLength);

      var dataIndex = 0;

      var s = String.fromCharCode(_data[dataIndex]);
      dataIndex += 1;

      while (dataIndex < _data.length) {

        var c = String.fromCharCode(_data[dataIndex]);
        dataIndex += 1;

        if (table.contains(s + c) ) {

          s = s + c;

        } else {

          bitOut.write(table.indexOf(s), bitLength);

          if (table.size() < 0xfff) {

            if (table.size() == (1 << bitLength) ) {
              bitLength += 1;
            }

            table.add(s + c);
          }

          s = c;
        }
      }

      bitOut.write(table.indexOf(s), bitLength);

      // end code
      bitOut.write(endCode, bitLength);

      bitOut.flush();

      return byteOut.toByteArray();
    };

    var lzwTable = function() {

      var _map = {};
      var _size = 0;

      var _this = {};

      _this.add = function(key) {
        if (_this.contains(key) ) {
          throw 'dup key:' + key;
        }
        _map[key] = _size;
        _size += 1;
      };

      _this.size = function() {
        return _size;
      };

      _this.indexOf = function(key) {
        return _map[key];
      };

      _this.contains = function(key) {
        return typeof _map[key] != 'undefined';
      };

      return _this;
    };

    return _this;
  };

  var createDataURL = function(width, height, getPixel) {
    var gif = gifImage(width, height);
    for (var y = 0; y < height; y += 1) {
      for (var x = 0; x < width; x += 1) {
        gif.setPixel(x, y, getPixel(x, y) );
      }
    }

    var b = byteArrayOutputStream();
    gif.write(b);

    var base64 = base64EncodeOutputStream();
    var bytes = b.toByteArray();
    for (var i = 0; i < bytes.length; i += 1) {
      base64.writeByte(bytes[i]);
    }
    base64.flush();

    return 'data:image/gif;base64,' + base64;
  };

  //---------------------------------------------------------------------
  // returns qrcode function.

  return qrcode;
}();

// multibyte support
!function() {

  qrcode.stringToBytesFuncs['UTF-8'] = function(s) {
    // http://stackoverflow.com/questions/18729405/how-to-convert-utf8-string-to-byte-array
    function toUTF8Array(str) {
      var utf8 = [];
      for (var i=0; i < str.length; i++) {
        var charcode = str.charCodeAt(i);
        if (charcode < 0x80) utf8.push(charcode);
        else if (charcode < 0x800) {
          utf8.push(0xc0 | (charcode >> 6),
              0x80 | (charcode & 0x3f));
        }
        else if (charcode < 0xd800 || charcode >= 0xe000) {
          utf8.push(0xe0 | (charcode >> 12),
              0x80 | ((charcode>>6) & 0x3f),
              0x80 | (charcode & 0x3f));
        }
        // surrogate pair
        else {
          i++;
          // UTF-16 encodes 0x10000-0x10FFFF by
          // subtracting 0x10000 and splitting the
          // 20 bits of 0x0-0xFFFFF into two halves
          charcode = 0x10000 + (((charcode & 0x3ff)<<10)
            | (str.charCodeAt(i) & 0x3ff));
          utf8.push(0xf0 | (charcode >>18),
              0x80 | ((charcode>>12) & 0x3f),
              0x80 | ((charcode>>6) & 0x3f),
              0x80 | (charcode & 0x3f));
        }
      }
      return utf8;
    }
    return toUTF8Array(s);
  };

}();

(function (factory) {
  if (typeof define === 'function' && define.amd) {
      define([], factory);
  } else if (typeof exports === 'object') {
      module.exports = factory();
  }
}(function () {
    return qrcode;
}));


  return module.exports;
})();

/* EMBEDDED_ASR_BRIDGE_START */
const ASR_BRIDGE_B64 = "IyEvdXNyL2Jpbi9lbnYgcHl0aG9uMwojIC0qLSBjb2Rpbmc6IHV0Zi04IC0qLQoiIiJhc3JfYnJpZGdlLnB5IOKAlCDnu5kgT2JzaWRpYW4g5o+S5Lu255So55qE5pys5Zyw6L2s5b2V5qGl44CCCgrnlKjms5XvvJoKICBweXRob24gYXNyX2JyaWRnZS5weSAtLXVybCA86KeG6aKR6ZO+5o6lPiBbLS1tZWRpYS11cmwgPOebtOmTvj5dIFstLW1vZGVsIGxhcmdlLXYzXQogICAgICAgICAgICAgICAgICAgICAgIFstLWxhbmd1YWdlIHpoXSBbLS1kZXZpY2UgYXV0b3xjdWRhfGNwdV0gWy0tcHJvbXB0ICLng63or40s5pyv6K+tIl0KICAgICAgICAgICAgICAgICAgICAgICBbLS15dGRscCB5dC1kbHBdCgrovpPlh7rvvIhzdGRvdXQg5pyA5ZCO5LiA6KGM77yJ77yaCiAgeyJzZWdtZW50cyI6IFtb56eSLCAi5paH5pysIiwgMOaIljFdLCAuLi5dLCAibGFuZ3VhZ2UiOiAiemgiLCAiZHVyYXRpb24iOiAyOTQuMywKICAgImRldmljZSI6ICJjdWRhIiwgIm1vZGVsIjogImxhcmdlLXYzIiwgImNvdW50IjogNDIsICJ2YWQiOiB0cnVlLCAibG93Y29uZiI6IDN9CnNlZ21lbnRzIOavj+auteesrOS4iemhue+8mjEgPSDnva7kv6HluqbkvY7vvIjmj5Lku7blj6rmoKHlr7nov5nnsbvmrrXvvInjgIIK5pel5b+X5LiA5b6L6LWwIHN0ZGVycu+8jOS4jeW9seWTjeaPkuS7tuino+aekOOAggoiIiIKaW1wb3J0IGFyZ3BhcnNlCmltcG9ydCBqc29uCmltcG9ydCBvcwppbXBvcnQgcmUKaW1wb3J0IHNodXRpbAppbXBvcnQgc3VicHJvY2VzcwppbXBvcnQgc3lzCmltcG9ydCB0ZW1wZmlsZQoKb3MuZW52aXJvbi5zZXRkZWZhdWx0KCJIRl9FTkRQT0lOVCIsICJodHRwczovL2hmLW1pcnJvci5jb20iKQpvcy5lbnZpcm9uLnNldGRlZmF1bHQoIkhGX0hVQl9PRkZMSU5FIiwgIjAiKQoKdHJ5OgogICAgc3lzLnN0ZG91dC5yZWNvbmZpZ3VyZShlbmNvZGluZz0idXRmLTgiKQogICAgc3lzLnN0ZGVyci5yZWNvbmZpZ3VyZShlbmNvZGluZz0idXRmLTgiKQpleGNlcHQgRXhjZXB0aW9uOgogICAgcGFzcwoKCmRlZiBsb2cobXNnKToKICAgIHByaW50KG1zZywgZmlsZT1zeXMuc3RkZXJyLCBmbHVzaD1UcnVlKQoKCmRlZiBydW5fYnl0ZXMoY21kLCB0aW1lb3V0PTE4MDApOgogICAgbG9nKCIkICIgKyAiICIuam9pbihjbWQpKQogICAgcmV0dXJuIHN1YnByb2Nlc3MucnVuKGNtZCwgY2FwdHVyZV9vdXRwdXQ9VHJ1ZSwgdGltZW91dD10aW1lb3V0KQoKCmRlZiBkb3dubG9hZF9hdWRpbyh1cmwsIHl0ZGxwLCB0bXAsIGNvb2tpZT0iIik6CiAgICBvdXQgPSBzdHIodG1wIC8gImF1ZGlvLiUoZXh0KXMiKQogICAgY21kID0gW3l0ZGxwLCAiLWYiLCAiYmVzdGF1ZGlvW2V4dD1tNGFdL2Jlc3RhdWRpby9iZXN0IiwKICAgICAgICAgICAiLS1uby13YXJuaW5ncyIsICItLW5vLXBsYXlsaXN0Il0KICAgIGlmIGNvb2tpZToKICAgICAgICBjbWQgKz0gWyItLWFkZC1oZWFkZXIiLCBmIkNvb2tpZToge2Nvb2tpZX0iXQogICAgY21kICs9IFsiLW8iLCBvdXQsIHVybF0KICAgIHAgPSBydW5fYnl0ZXMoY21kKQogICAgZmlsZXMgPSBbZiBmb3IgZiBpbiB0bXAuZ2xvYigiYXVkaW8uKiIpIGlmIGYuaXNfZmlsZSgpXQogICAgaWYgbm90IGZpbGVzOgogICAgICAgIHJhaXNlIFJ1bnRpbWVFcnJvcigi6Z+z6aKR5LiL6L295aSx6LSlOiAiICsgKHAuc3RkZXJyIG9yIGIiIikuZGVjb2RlKCJ1dGYtOCIsICJyZXBsYWNlIilbLTUwMDpdKQogICAgcmV0dXJuIGZpbGVzWzBdCgoKIyDmipbpn7Pov5nnsbvlubPlj7DmsqHmnInlubPlj7DlrZfluZXjgIHkuZ/kuI3nu5kgeXQtZGxwIOaKk++8iOimgeaWsOmynCBDb29raWXvvInvvIwKIyDmkq3mlL7lmajph4zog73nm7TmjqXmi7/liLAgQ0ROIOebtOmTvu+8jOi/memHjOWwseeUqCB1cmxsaWIg55u05LiL77yM57uV5byAIHl0LWRscOOAggpESVJFQ1RfTUVESUFfUkUgPSByZS5jb21waWxlKHIiXC4obXA0fG00YXxtcDN8d2VibXxhYWN8bTRzKShcP3wkKSIsIHJlLkkpCgoKZGVmIGRvd25sb2FkX2RpcmVjdCh1cmwsIHRtcCwgcmVmZXJlcj0iaHR0cHM6Ly93d3cuZG91eWluLmNvbS8iKToKICAgIGltcG9ydCB1cmxsaWIucmVxdWVzdAoKICAgIG91dCA9IHRtcCAvICJhdWRpby5tcDQiCiAgICByZXEgPSB1cmxsaWIucmVxdWVzdC5SZXF1ZXN0KHVybCwgaGVhZGVycz17CiAgICAgICAgIlVzZXItQWdlbnQiOiAoIk1vemlsbGEvNS4wIChXaW5kb3dzIE5UIDEwLjA7IFdpbjY0OyB4NjQpIEFwcGxlV2ViS2l0LzUzNy4zNiAiCiAgICAgICAgICAgICAgICAgICAgICAgIihLSFRNTCwgbGlrZSBHZWNrbykgQ2hyb21lLzE0MC4wLjAuMCBTYWZhcmkvNTM3LjM2IiksCiAgICAgICAgIlJlZmVyZXIiOiByZWZlcmVyIG9yICJodHRwczovL3d3dy5kb3V5aW4uY29tLyIsCiAgICAgICAgIkFjY2VwdCI6ICIqLyoiLAogICAgfSkKICAgIGxvZyhmIiQgR0VUIHt1cmxbOjEyMF194oCmIikKICAgIHdpdGggdXJsbGliLnJlcXVlc3QudXJsb3BlbihyZXEsIHRpbWVvdXQ9MTgwKSBhcyByZXNwLCBvcGVuKG91dCwgIndiIikgYXMgZjoKICAgICAgICBzaHV0aWwuY29weWZpbGVvYmoocmVzcCwgZikKICAgIGlmIG91dC5zdGF0KCkuc3Rfc2l6ZSA8IDEwICogMTAyNDoKICAgICAgICByYWlzZSBSdW50aW1lRXJyb3IoIuebtOmTvuS4i+i9veeahOaWh+S7tuWkquWwj++8jOWPr+iDveaYr+mYsuebl+mTvuaIluW3sui/h+acnyIpCiAgICByZXR1cm4gb3V0CgoKZGVmIGxvYWRfYXVkaW8ocGF0aCwgc3I9MTYwMDApOgogICAgaW1wb3J0IG51bXB5IGFzIG5wCiAgICBwID0gcnVuX2J5dGVzKFsiZmZtcGVnIiwgIi1ub3N0ZGluIiwgIi1oaWRlX2Jhbm5lciIsICItbG9nbGV2ZWwiLCAiZXJyb3IiLAogICAgICAgICAgICAgICAgICAgIi1pIiwgc3RyKHBhdGgpLCAiLWYiLCAiczE2bGUiLCAiLWFjIiwgIjEiLCAiLWFyIiwgc3RyKHNyKSwgIi0iXSkKICAgIGlmIHAucmV0dXJuY29kZSAhPSAwIG9yIG5vdCBwLnN0ZG91dDoKICAgICAgICByYWlzZSBSdW50aW1lRXJyb3IoImZmbXBlZyDop6PnoIHlpLHotKU6ICIgKyAocC5zdGRlcnIgb3IgYiIiKS5kZWNvZGUoInV0Zi04IiwgInJlcGxhY2UiKVstNDAwOl0pCiAgICByZXR1cm4gbnAuZnJvbWJ1ZmZlcihwLnN0ZG91dCwgZHR5cGU9bnAuaW50MTYpLmFzdHlwZSgiZmxvYXQzMiIpIC8gMzI3NjguMAoKCnRyeToKICAgIGZyb20gb3BlbmNjIGltcG9ydCBPcGVuQ0MKICAgIFQyUyA9IE9wZW5DQygidDJzIikKZXhjZXB0IEV4Y2VwdGlvbjoKICAgIFQyUyA9IE5vbmUKCgpkZWYgc2ltcGxpZmllZCh0ZXh0KToKICAgICIiIldoaXNwZXIg5Zyo5Lit5paH5Y+j6Z+zL+S4reiLsea3t+ivtOaXtuWPr+iDveWQkOWHuue5geS9k++8jOe7n+S4gOi9rOeugOS9k+OAgiIiIgogICAgaWYgbm90IHRleHQ6CiAgICAgICAgcmV0dXJuIHRleHQKICAgIHJldHVybiBUMlMuY29udmVydCh0ZXh0KSBpZiBUMlMgZWxzZSB0ZXh0CgoKTk9JU0VfUkUgPSByZS5jb21waWxlKHIiXltcc+KZqvCfjrUqXFtcKO+8iF0qKG11c2ljfOmfs+S5kHxhcHBsYXVzZXzmjozlo7B86Z2Z6Z+zfHNpbGVuY2UpW1xz4pmq8J+OtSpcXVwp77yJXSokIiwgcmUuSSkKCgpkZWYgZHJvcF9ub2lzZShpdGVtcyk6CiAgICAiIiJ3aGlzcGVyIOWvuee6r+mfs+S5kOinhumikeS8muWQkOWHuiAiTXVzaWMiIOi/meexu+agh+etvu+8jOS4jeiDveW9k+i9rOW9leeUqOOAgiIiIgogICAgb3V0ID0gW10KICAgIGZvciBzdGFydCwgdGV4dCwgdW5zdXJlIGluIGl0ZW1zOgogICAgICAgIHQgPSAodGV4dCBvciAiIikuc3RyaXAoKQogICAgICAgIGlmIG5vdCB0IG9yIE5PSVNFX1JFLm1hdGNoKHQpOgogICAgICAgICAgICBjb250aW51ZQogICAgICAgIG91dC5hcHBlbmQoW3N0YXJ0LCB0LCB1bnN1cmVdKQogICAgcmV0dXJuIG91dAoKCmRlZiBtZXJnZShpdGVtcywgbWluX2NoYXJzPTI0LCBtYXhfZ2FwPTguMCwgbWF4X2NoYXJzPTE0MCk6CiAgICBvdXQgPSBbXQogICAgZm9yIHN0YXJ0LCB0ZXh0LCB1bnN1cmUgaW4gaXRlbXM6CiAgICAgICAgaWYgb3V0OgogICAgICAgICAgICBscywgbHQsIGx1ID0gb3V0Wy0xXQogICAgICAgICAgICBlbmRlZCA9IGJvb2wocmUuc2VhcmNoKHIiW+OAgu+8n++8gT8hLu+8mztdJCIsIGx0KSkgYW5kIGxlbihsdCkgPj0gbWluX2NoYXJzCiAgICAgICAgICAgIGlmIChub3QgZW5kZWQgYW5kIGxlbihsdCkgPCBtYXhfY2hhcnMgYW5kIGxlbihsdCkgPCBtaW5fY2hhcnMgKiA0CiAgICAgICAgICAgICAgICAgICAgYW5kIHN0YXJ0IC0gbHMgPD0gbWF4X2dhcCBhbmQgbGVuKGx0KSArIGxlbih0ZXh0KSA8PSBtYXhfY2hhcnMpOgogICAgICAgICAgICAgICAgb3V0Wy0xXSA9IFtscywgKGx0ICsgIiAiICsgdGV4dCkuc3RyaXAoKSwgMSBpZiAobHUgb3IgdW5zdXJlKSBlbHNlIDBdCiAgICAgICAgICAgICAgICBjb250aW51ZQogICAgICAgIG91dC5hcHBlbmQoW3N0YXJ0LCB0ZXh0LCB1bnN1cmVdKQogICAgcmV0dXJuIG91dAoKCmRlZiBzZXR1cF9jdWRhX2RsbHMoKToKICAgICIiIldpbmRvd3Mg5LiKIHBpcCDoo4XnmoQgbnZpZGlhLSotY3UxMiDnmoQgRExMIOS4jeWcqCBQQVRIIOmHjO+8jGN0cmFuc2xhdGUyIOaJvuS4jeWIsCBjdWJsYXM2NF8xMi5kbGzjgIIKICAgIOi/memHjOaKiiBzaXRlLXBhY2thZ2VzL252aWRpYS97Y3VibGFzLGN1ZG5uLGN1ZGFfbnZydGN9L2JpbiDliqDov5sgRExMIOaQnOe0oui3r+W+hOOAgiIiIgogICAgaWYgbm90IHN5cy5wbGF0Zm9ybS5zdGFydHN3aXRoKCJ3aW4iKToKICAgICAgICByZXR1cm4gW10KICAgIGFkZGVkID0gW10KICAgIHRyeToKICAgICAgICBpbXBvcnQgc2l0ZQogICAgICAgIGJhc2VzID0gW10KICAgICAgICB0cnk6CiAgICAgICAgICAgIGJhc2VzLmV4dGVuZChzaXRlLmdldHNpdGVwYWNrYWdlcygpKQogICAgICAgIGV4Y2VwdCBFeGNlcHRpb246CiAgICAgICAgICAgIHBhc3MKICAgICAgICB0cnk6CiAgICAgICAgICAgIGJhc2VzLmFwcGVuZChzaXRlLmdldHVzZXJzaXRlcGFja2FnZXMoKSkKICAgICAgICBleGNlcHQgRXhjZXB0aW9uOgogICAgICAgICAgICBwYXNzCiAgICAgICAgZm9yIGJhc2UgaW4gYmFzZXM6CiAgICAgICAgICAgIGZvciBzdWIgaW4gKCJjdWJsYXMiLCAiY3Vkbm4iLCAiY3VkYV9udnJ0YyIsICJjdWRhX3J1bnRpbWUiKToKICAgICAgICAgICAgICAgIHAgPSBvcy5wYXRoLmpvaW4oYmFzZSwgIm52aWRpYSIsIHN1YiwgImJpbiIpCiAgICAgICAgICAgICAgICBpZiBub3Qgb3MucGF0aC5pc2RpcihwKToKICAgICAgICAgICAgICAgICAgICBjb250aW51ZQogICAgICAgICAgICAgICAgdHJ5OgogICAgICAgICAgICAgICAgICAgIG9zLmFkZF9kbGxfZGlyZWN0b3J5KHApCiAgICAgICAgICAgICAgICBleGNlcHQgRXhjZXB0aW9uOgogICAgICAgICAgICAgICAgICAgIHBhc3MKICAgICAgICAgICAgICAgIG9zLmVudmlyb25bIlBBVEgiXSA9IHAgKyBvcy5wYXRoc2VwICsgb3MuZW52aXJvbi5nZXQoIlBBVEgiLCAiIikKICAgICAgICAgICAgICAgIGFkZGVkLmFwcGVuZChwKQogICAgZXhjZXB0IEV4Y2VwdGlvbiBhcyBleGM6CiAgICAgICAgbG9nKGYiW2Fzcl0g5re75YqgIENVREEgRExMIOi3r+W+hOWksei0pe+8mntleGN9IikKICAgIGlmIGFkZGVkOgogICAgICAgIGxvZygiW2Fzcl0gQ1VEQSBETEwg6Lev5b6E77yaIiArICI7ICIuam9pbihhZGRlZCkpCiAgICByZXR1cm4gYWRkZWQKCgpkZWYgaGFzX2F1ZGlvX3N0cmVhbShwYXRoKToKICAgICIiIuebtOmTvuS4i+WbnuadpeeahOWPr+iDveaYr+aKlumfs+eahOWNoOS9jeinhumike+8iOWPquacieeUu+mdouOAgeayoeaciemfs+i9qO+8ie+8jOWFiOaOouS4gOS4i+WGjeino+eggeOAgiIiIgogICAgdHJ5OgogICAgICAgIHAgPSBydW5fYnl0ZXMoWyJmZm1wZWciLCAiLW5vc3RkaW4iLCAiLWhpZGVfYmFubmVyIiwgIi1pIiwgc3RyKHBhdGgpXSwgdGltZW91dD0xMjApCiAgICBleGNlcHQgRXhjZXB0aW9uOgogICAgICAgIHJldHVybiBUcnVlICAjIOaOoua1i+Wksei0peWwseWIq+aLpu+8jOS6pOe7meWQjumdouino+eggeaKpeecn+WunumUmeivrwogICAgZXJyID0gKHAuc3RkZXJyIG9yIGIiIikuZGVjb2RlKCJ1dGYtOCIsICJyZXBsYWNlIikKICAgIGlmICJTdHJlYW0gIyIgbm90IGluIGVycjoKICAgICAgICByZXR1cm4gVHJ1ZQogICAgcmV0dXJuICJBdWRpbzoiIGluIGVycgoKCmRlZiBjdWRhX2xpYnNfcmVhZHkoKToKICAgICIiIldpbmRvd3Mg5LiKIGN1Ymxhcy9jdWRubiDnmoQgRExMIOe8uuWkseaXtu+8jOaooeWei+iDveWKoOi9veS9hiB0cmFuc2NyaWJlIOS8muW0qe+8jOaPkOWJjeWIpOaOieOAgiIiIgogICAgaWYgbm90IHN5cy5wbGF0Zm9ybS5zdGFydHN3aXRoKCJ3aW4iKToKICAgICAgICByZXR1cm4gVHJ1ZQogICAgdHJ5OgogICAgICAgIGltcG9ydCBjdHlwZXMKICAgICAgICBjdHlwZXMuV2luRExMKCJjdWJsYXM2NF8xMi5kbGwiKQogICAgICAgIHJldHVybiBUcnVlCiAgICBleGNlcHQgRXhjZXB0aW9uOgogICAgICAgIHBhc3MKICAgIHRyeToKICAgICAgICBpbXBvcnQgc2l0ZQogICAgICAgIGJhc2VzID0gbGlzdChzaXRlLmdldHNpdGVwYWNrYWdlcygpKSArIFtzaXRlLmdldHVzZXJzaXRlcGFja2FnZXMoKV0KICAgIGV4Y2VwdCBFeGNlcHRpb246CiAgICAgICAgYmFzZXMgPSBbXQogICAgZm9yIGJhc2UgaW4gYmFzZXM6CiAgICAgICAgZm9yIHN1YiBpbiAoImN1YmxhcyIsICJjdWRubiIpOgogICAgICAgICAgICBkID0gb3MucGF0aC5qb2luKGJhc2UsICJudmlkaWEiLCBzdWIsICJiaW4iKQogICAgICAgICAgICBpZiBub3Qgb3MucGF0aC5pc2RpcihkKToKICAgICAgICAgICAgICAgIGNvbnRpbnVlCiAgICAgICAgICAgIHRyeToKICAgICAgICAgICAgICAgIG9zLmFkZF9kbGxfZGlyZWN0b3J5KGQpCiAgICAgICAgICAgIGV4Y2VwdCBFeGNlcHRpb246CiAgICAgICAgICAgICAgICBwYXNzCiAgICAgICAgICAgIG9zLmVudmlyb25bIlBBVEgiXSA9IGQgKyBvcy5wYXRoc2VwICsgb3MuZW52aXJvbi5nZXQoIlBBVEgiLCAiIikKICAgICAgICAgICAgdHJ5OgogICAgICAgICAgICAgICAgaW1wb3J0IGN0eXBlcwogICAgICAgICAgICAgICAgY3R5cGVzLldpbkRMTCgiY3VibGFzNjRfMTIuZGxsIikKICAgICAgICAgICAgICAgIHJldHVybiBUcnVlCiAgICAgICAgICAgIGV4Y2VwdCBFeGNlcHRpb246CiAgICAgICAgICAgICAgICBjb250aW51ZQogICAgcmV0dXJuIEZhbHNlCgoKZGVmIGxvYWRfbW9kZWwobmFtZSwgd2FudCk6CiAgICAiIiJ3YW50OiBhdXRvIC8gY3VkYSAvIGNwdeOAgmN1ZGEg5aSx6LSl5pe277yIYXV0b++8ieiHquWKqOmAgOWbniBDUFXjgIIiIiIKICAgIGZyb20gZmFzdGVyX3doaXNwZXIgaW1wb3J0IFdoaXNwZXJNb2RlbAogICAgd2FudCA9ICh3YW50IG9yICJhdXRvIikubG93ZXIoKQogICAgaWYgd2FudCBpbiAoImN1ZGEiLCAiYXV0byIpOgogICAgICAgIHRyeToKICAgICAgICAgICAgaW1wb3J0IGN0cmFuc2xhdGUyCiAgICAgICAgICAgIG4gPSAwCiAgICAgICAgICAgIHRyeToKICAgICAgICAgICAgICAgIG4gPSBjdHJhbnNsYXRlMi5nZXRfY3VkYV9kZXZpY2VfY291bnQoKQogICAgICAgICAgICBleGNlcHQgRXhjZXB0aW9uOgogICAgICAgICAgICAgICAgbiA9IDAKICAgICAgICAgICAgaWYgbiA8PSAwIGFuZCB3YW50ID09ICJjdWRhIjoKICAgICAgICAgICAgICAgIGxvZygiW2Fzcl0g5rKh5qOA5rWL5YiwIENVREEg6K6+5aSH77yM5pS56LWwIENQVSIpCiAgICAgICAgICAgIGVsaWYgbiA+IDAgYW5kIG5vdCBjdWRhX2xpYnNfcmVhZHkoKToKICAgICAgICAgICAgICAgIGxvZygiW2Fzcl0g5qOA5rWL5YiwIEdQVe+8jOS9hue8uuWwkSBjdWJsYXM2NF8xMi5kbGzvvIjpnIAgcGlwIGluc3RhbGwgbnZpZGlhLWN1Ymxhcy1jdTEyIG52aWRpYS1jdWRubi1jdTEy77yJ77yM5pS56LWwIENQVSIpCiAgICAgICAgICAgIGVsaWYgbiA+IDA6CiAgICAgICAgICAgICAgICBzZXR1cF9jdWRhX2RsbHMoKQogICAgICAgICAgICAgICAgZm9yIGNvbXB1dGUgaW4gKCJpbnQ4X2Zsb2F0MTYiLCAiZmxvYXQxNiIsICJpbnQ4Iik6CiAgICAgICAgICAgICAgICAgICAgdHJ5OgogICAgICAgICAgICAgICAgICAgICAgICBtID0gV2hpc3Blck1vZGVsKG5hbWUsIGRldmljZT0iY3VkYSIsIGNvbXB1dGVfdHlwZT1jb21wdXRlKQogICAgICAgICAgICAgICAgICAgICAgICBsb2coZiJbYXNyXSDmqKHlnosge25hbWV9IOW3suWKoOi9veWIsCBHUFXvvIh7Y29tcHV0ZX3vvIkiKQogICAgICAgICAgICAgICAgICAgICAgICByZXR1cm4gbSwgImN1ZGEiLCBjb21wdXRlCiAgICAgICAgICAgICAgICAgICAgZXhjZXB0IEV4Y2VwdGlvbiBhcyBleGM6CiAgICAgICAgICAgICAgICAgICAgICAgIGxvZyhmIlthc3JdIEdQVSDliqDovb3lpLHotKXvvIh7Y29tcHV0ZX3vvInvvJp7ZXhjfSIpCiAgICAgICAgZXhjZXB0IEV4Y2VwdGlvbiBhcyBleGM6CiAgICAgICAgICAgIGxvZyhmIlthc3JdIOaOoua1iyBDVURBIOWksei0pe+8mntleGN9IikKICAgICAgICBpZiB3YW50ID09ICJjdWRhIjoKICAgICAgICAgICAgbG9nKCJbYXNyXSBHUFUg5LiN5Y+v55So77yM6YCA5ZueIENQVSIpCiAgICBtID0gV2hpc3Blck1vZGVsKG5hbWUsIGRldmljZT0iY3B1IiwgY29tcHV0ZV90eXBlPSJpbnQ4IikKICAgIGxvZyhmIlthc3JdIOaooeWeiyB7bmFtZX0g5bey5Yqg6L295YiwIENQVe+8iGludDjvvIkiKQogICAgcmV0dXJuIG0sICJjcHUiLCAiaW50OCIKCgpkZWYgb2NyX2RpcihwYXRocywgbGFuZz0iY2giLCBlbmdpbmU9Tm9uZSk6CiAgICAiIiLmnKzlnLAgT0NS77ya5oqK5o+S5Lu26KOB5aW955qE5a2X5bmV5p2h6YCQ5byg6K+75oiQ5paH5a2X77yIMCB0b2tlbu+8jOS4jeiBlOe9ke+8ieOAggoKICAgIHBhdGhzOiDlvaLlpoIgLi4uL2YtPOenkioxMD4ucG5nIOeahOWbvueJh+WIl+ihqO+8jOaWh+S7tuWQjemHjOeahOaVsOWtl+WwseaYr+ivpeW4p+aXtumXtOOAggogICAgZW5naW5lOiDluLjpqbvmqKHlvI/ph4zlpI3nlKjlkIzkuIDkuKogUmFwaWRPQ1Ig5a6e5L6L77yI55yB5o6J5q+P5qyh57qmIDE1IOenkueahOWIneWni+WMlu+8iQogICAgIiIiCiAgICBmcm9tIHBhdGhsaWIgaW1wb3J0IFBhdGgKICAgIGlmIGVuZ2luZSBpcyBOb25lOgogICAgICAgIHRyeToKICAgICAgICAgICAgZnJvbSByYXBpZG9jcl9vbm54cnVudGltZSBpbXBvcnQgUmFwaWRPQ1IKICAgICAgICBleGNlcHQgRXhjZXB0aW9uIGFzIGV4YzoKICAgICAgICAgICAgcmFpc2UgUnVudGltZUVycm9yKAogICAgICAgICAgICAgICAgIuayoeijheacrOWcsCBPQ1LvvIhyYXBpZG9jci1vbm54cnVudGltZe+8ieOAguWIsOaPkuS7tuiuvue9riDihpIg6L2s5b2V5LiO546v5aKDIOKGkiDmnKzlnLDlrZfluZUgT0NSIOeCueOAjOWuieijheOAje+8jCIKICAgICAgICAgICAgICAgICLmiJYgcGlwIGluc3RhbGwgcmFwaWRvY3Itb25ueHJ1bnRpbWXjgIIiKSBmcm9tIGV4YwogICAgICAgIGVuZ2luZSA9IFJhcGlkT0NSKCkKICAgIG91dCA9IFtdCiAgICBmaWxlcyA9IFtQYXRoKHApIGZvciBwIGluIHBhdGhzIGlmIHBdCiAgICBpZiBub3QgZmlsZXM6CiAgICAgICAgIyDmsqHnu5nlhbfkvZPmlofku7blsLHlvZPmlbTkuKrnm67lvZUKICAgICAgICByZXR1cm4gb3V0CiAgICBmb3IgaWR4LCBmIGluIGVudW1lcmF0ZShmaWxlcyk6CiAgICAgICAgaWYgbm90IGYuaXNfZmlsZSgpOgogICAgICAgICAgICBjb250aW51ZQogICAgICAgICMg5o+S5Lu25oq955qE5a2X5bmV5bin5Y+rIGYtPOenkioxMD4ucG5n77yb5pmu6YCa5Zu+54mH77yIaW1nLnBuZ++8ieayoeacieaXtumXtO+8jOeUqOW6j+WPt+WNoOS9jQogICAgICAgIHRyeToKICAgICAgICAgICAgdCA9IGludChmLnN0ZW0uc3BsaXQoIi0iKVsxXSkgLyAxMC4wCiAgICAgICAgZXhjZXB0IEV4Y2VwdGlvbjoKICAgICAgICAgICAgdCA9IGZsb2F0KGlkeCkKICAgICAgICB0cnk6CiAgICAgICAgICAgIHJlcywgXyA9IGVuZ2luZShzdHIoZikpCiAgICAgICAgZXhjZXB0IEV4Y2VwdGlvbiBhcyBleGM6CiAgICAgICAgICAgIGxvZyhmIltvY3JdIHtmLm5hbWV9IOivhuWIq+Wksei0pe+8mntleGN9IikKICAgICAgICAgICAgY29udGludWUKICAgICAgICB0ZXh0ID0gIiAiLmpvaW4oKHhbMV0gb3IgIiIpLnN0cmlwKCkgZm9yIHggaW4gKHJlcyBvciBbXSkgaWYgeCBhbmQgbGVuKHgpID4gMSkuc3RyaXAoKQogICAgICAgIGlmIHRleHQ6CiAgICAgICAgICAgIG91dC5hcHBlbmQoW3JvdW5kKHQsIDIpLCB0ZXh0XSkKICAgIHJldHVybiBvdXQKCgojIOW4uOmpu+aooeW8j+S4i+eahOaooeWei+e8k+WtmO+8muWQjOS4gOS4quaooeWei+WPquWKoOi9veS4gOasoQpfTU9ERUxfQ0FDSEUgPSB7fQoKCmRlZiBnZXRfbW9kZWwobmFtZSwgd2FudCwgY2FjaGU9Tm9uZSk6CiAgICBjYWNoZSA9IF9NT0RFTF9DQUNIRSBpZiBjYWNoZSBpcyBOb25lIGVsc2UgY2FjaGUKICAgIGtleSA9IChuYW1lLCAod2FudCBvciAiYXV0byIpLmxvd2VyKCkpCiAgICBpZiBrZXkgaW4gY2FjaGU6CiAgICAgICAgbG9nKGYiW2Fzcl0g5aSN55So5bey5Yqg6L2955qE5qih5Z6LIHtuYW1lfSIpCiAgICAgICAgcmV0dXJuIGNhY2hlW2tleV0KICAgIG0gPSBsb2FkX21vZGVsKG5hbWUsIHdhbnQpCiAgICBjYWNoZVtrZXldID0gbQogICAgcmV0dXJuIG0KCgpkZWYgdHJhbnNjcmliZV9qb2IobywgY2FjaGU9Tm9uZSk6CiAgICAiIiLot5HkuIDmrKHlrozmlbTovazlvZXvvIzov5Tlm54gcGF5bG9hZCBkaWN077yI5LiN5omT5Y2w77yJ44CCCgogICAgbzogdXJsIC8gbWVkaWFfdXJsIC8gcmVmZXJlciAvIGNvb2tpZSAvIG1vZGVsIC8gbGFuZ3VhZ2UgLyBkZXZpY2UgLyBwcm9tcHQgLyBiZWFtIC8geXRkbHAKICAgICIiIgogICAgdXJsID0gby5nZXQoInVybCIpIG9yICIiCiAgICBtZWRpYV91cmwgPSBvLmdldCgibWVkaWFfdXJsIikgb3IgIiIKICAgIHJlZmVyZXIgPSBvLmdldCgicmVmZXJlciIpIG9yICIiCiAgICBjb29raWUgPSBvLmdldCgiY29va2llIikgb3IgIiIKICAgIG1vZGVsX25hbWUgPSBvLmdldCgibW9kZWwiKSBvciAic21hbGwiCiAgICBkZXZpY2Vfd2FudCA9IG8uZ2V0KCJkZXZpY2UiKSBvciAiYXV0byIKICAgIGJlYW0gPSBpbnQoby5nZXQoImJlYW0iKSBvciA1KQogICAgd2FudF9wcm9tcHQgPSAoby5nZXQoInByb21wdCIpIG9yICIiKS5zdHJpcCgpIG9yIE5vbmUKICAgIHl0ZGxwID0gby5nZXQoInl0ZGxwIikgb3IgInl0LWRscCIKCiAgICBzZXR1cF9jdWRhX2RsbHMoKQogICAgdG1wID0gdGVtcGZpbGUubWtkdGVtcChwcmVmaXg9InZucy1hc3ItIikKICAgIHRyeToKICAgICAgICB0bXBfcGF0aCA9IF9faW1wb3J0X18oInBhdGhsaWIiKS5QYXRoKHRtcCkKICAgICAgICBpZiBtZWRpYV91cmwgYW5kIChESVJFQ1RfTUVESUFfUkUuc2VhcmNoKG1lZGlhX3VybCkgb3IgImRvdXlpbnZvZCIgaW4gbWVkaWFfdXJsCiAgICAgICAgICAgICAgICAgICAgICAgICAgb3IgImJ5dGVjZG4iIGluIG1lZGlhX3VybCk6CiAgICAgICAgICAgIHRyeToKICAgICAgICAgICAgICAgIGF1ZGlvID0gZG93bmxvYWRfZGlyZWN0KG1lZGlhX3VybCwgdG1wX3BhdGgsIHJlZmVyZXIpCiAgICAgICAgICAgIGV4Y2VwdCBFeGNlcHRpb24gYXMgZXhjOgogICAgICAgICAgICAgICAgbG9nKGYiW2Fzcl0g55u06ZO+5LiL6L295aSx6LSl77yM5Zue6YCAIHl0LWRscO+8mntleGN9IikKICAgICAgICAgICAgICAgIGF1ZGlvID0gZG93bmxvYWRfYXVkaW8odXJsLCB5dGRscCwgdG1wX3BhdGgsIGNvb2tpZSkKICAgICAgICBlbHNlOgogICAgICAgICAgICBhdWRpbyA9IGRvd25sb2FkX2F1ZGlvKHVybCwgeXRkbHAsIHRtcF9wYXRoLCBjb29raWUpCiAgICAgICAgbG9nKGYiW2Fzcl0g6Z+z6aKR5bCx57uqIHthdWRpby5zdGF0KCkuc3Rfc2l6ZSAvLyAxMDI0fSBLQiIpCiAgICAgICAgaWYgbm90IGhhc19hdWRpb19zdHJlYW0oYXVkaW8pOgogICAgICAgICAgICByYWlzZSBSdW50aW1lRXJyb3IoCiAgICAgICAgICAgICAgICAi5LiL6L295Zue5p2l55qE5paH5Lu25Y+q5pyJ55S76Z2i5rKh5pyJ6Z+z6L2o77ya6L+Z5p2h5oqW6Z+z55u06ZO+5piv56uZ54K555qE5Y2g5L2N6KeG6aKR77yI5aaCIHV1dV8yNjUubXA077yJ77yMIgogICAgICAgICAgICAgICAgIuaIluiAheebtOmTvuW3sui/h+acn+OAguivt+mHjeivle+8iOaPkuS7tuS8mumHjeaWsOino+aekOebtOmTvu+8ie+8jOaIluWFiOWcqOaKlumfs+mHjOaSreS4gOS4i+i/meadoeinhumikeOAgiIpCiAgICAgICAgc2FtcGxlcyA9IGxvYWRfYXVkaW8oYXVkaW8pCiAgICAgICAgbG9nKGYiW2Fzcl0g6YeH5qC354K5IHtsZW4oc2FtcGxlcyl9IikKCiAgICAgICAgIyDlhYjlgZrkuIDmrKEgVkFE77yI5b6I5L6/5a6c77yM5LiN5Yqg6L296K+G5Yir5qih5Z6L77yJ77ya57qv6Z+z5LmQ6KeG6aKR55u05o6l5Yik44CM5rKh5Lq65aOw44CN6L+U5Zue77yMCiAgICAgICAgIyDnnIHmjonliqDovb0gbGFyZ2UtdjPvvIjnuqYgMTBz77yJKyDmlbTmrrXor4bliKvnmoTml7bpl7QKICAgICAgICBzcGVlY2hfc2VjID0gMC4wCiAgICAgICAgdHJ5OgogICAgICAgICAgICBmcm9tIGZhc3Rlcl93aGlzcGVyLnZhZCBpbXBvcnQgZ2V0X3NwZWVjaF90aW1lc3RhbXBzLCBWYWRPcHRpb25zCiAgICAgICAgICAgIHN0YW1wcyA9IGdldF9zcGVlY2hfdGltZXN0YW1wcyhzYW1wbGVzLCBWYWRPcHRpb25zKCkpCiAgICAgICAgICAgIHNwZWVjaF9zZWMgPSBzdW0oZmxvYXQoc1siZW5kIl0gLSBzWyJzdGFydCJdKSBmb3IgcyBpbiBzdGFtcHMpIC8gMTYwMDAuMAogICAgICAgICAgICBsb2coZiJbYXNyXSBWQUQg5Lq65aOw5pe26ZW/IHtzcGVlY2hfc2VjOi4xZn1zIC8g5oC75pe26ZW/IHtsZW4oc2FtcGxlcykvMTYwMDA6LjFmfXMiKQogICAgICAgIGV4Y2VwdCBFeGNlcHRpb24gYXMgZXhjOgogICAgICAgICAgICBsb2coZiJbYXNyXSBWQUQg6aKE5qOA5aSx6LSl77yI57un57ut5q2j5bi46K+G5Yir77yJ77yae2V4Y30iKQogICAgICAgICAgICBzcGVlY2hfc2VjID0gLTEuMAoKICAgICAgICB0b3RhbF9zZWMgPSBsZW4oc2FtcGxlcykgLyAxNjAwMC4wIGlmIGxlbihzYW1wbGVzKSBlbHNlIDAuMAogICAgICAgIGlmIHNwZWVjaF9zZWMgPj0gMCBhbmQgdG90YWxfc2VjID4gNSBhbmQgc3BlZWNoX3NlYyA8IG1heCgxLjAsIHRvdGFsX3NlYyAqIDAuMDMpOgogICAgICAgICAgICByZXR1cm4gewogICAgICAgICAgICAgICAgInNlZ21lbnRzIjogW10sICJsYW5ndWFnZSI6ICIiLCAiZHVyYXRpb24iOiByb3VuZCh0b3RhbF9zZWMsIDIpLAogICAgICAgICAgICAgICAgImNvdW50IjogMCwgInZhZCI6IFRydWUsICJkZXZpY2UiOiAiIiwgIm1vZGVsIjogbW9kZWxfbmFtZSwKICAgICAgICAgICAgICAgICJsb3djb25mIjogMCwgIm5vX3NwZWVjaCI6IFRydWUsICJzcGVlY2hfc2Vjb25kcyI6IHJvdW5kKHNwZWVjaF9zZWMsIDIpLAogICAgICAgICAgICB9CgogICAgICAgIG1vZGVsLCBkZXZpY2UsIGNvbXB1dGUgPSBnZXRfbW9kZWwobW9kZWxfbmFtZSwgZGV2aWNlX3dhbnQsIGNhY2hlKQogICAgICAgIGxhbmcgPSBvLmdldCgibGFuZ3VhZ2UiKSBvciBOb25lCiAgICAgICAgcHJvbXB0ID0gd2FudF9wcm9tcHQKICAgICAgICBpZiBwcm9tcHQ6CiAgICAgICAgICAgIGxvZyhmIlthc3JdIOS9v+eUqOeDreivjSBpbml0aWFsX3Byb21wdO+8iHtsZW4ocHJvbXB0KX0g5a2X77yJIikKCiAgICAgICAgZGVmIGNvbGxlY3QodXNlX3ZhZCwgdXNlX21vZGVsPU5vbmUpOgogICAgICAgICAgICBzZWdzLCBpbmZvID0gKHVzZV9tb2RlbCBvciBtb2RlbCkudHJhbnNjcmliZSgKICAgICAgICAgICAgICAgIHNhbXBsZXMsIGxhbmd1YWdlPWxhbmcsIHZhZF9maWx0ZXI9dXNlX3ZhZCwgYmVhbV9zaXplPWJlYW0sCiAgICAgICAgICAgICAgICBjb25kaXRpb25fb25fcHJldmlvdXNfdGV4dD1GYWxzZSwKICAgICAgICAgICAgICAgIGluaXRpYWxfcHJvbXB0PXByb21wdCwKICAgICAgICAgICAgICAgIHRlbXBlcmF0dXJlPVswLjAsIDAuMiwgMC40LCAwLjYsIDAuOCwgMS4wXSwKICAgICAgICAgICAgICAgIGNvbXByZXNzaW9uX3JhdGlvX3RocmVzaG9sZD0yLjQsCiAgICAgICAgICAgICAgICBsb2dfcHJvYl90aHJlc2hvbGQ9LTEuMCwKICAgICAgICAgICAgICAgIG5vX3NwZWVjaF90aHJlc2hvbGQ9MC42LAogICAgICAgICAgICApCiAgICAgICAgICAgIGdvdCA9IFtdCiAgICAgICAgICAgIGxvdyA9IDAKICAgICAgICAgICAgZm9yIHNlZyBpbiBzZWdzOgogICAgICAgICAgICAgICAgdGV4dCA9IHNpbXBsaWZpZWQoc2VnLnRleHQuc3RyaXAoKSkKICAgICAgICAgICAgICAgIGlmIG5vdCB0ZXh0OgogICAgICAgICAgICAgICAgICAgIGNvbnRpbnVlCiAgICAgICAgICAgICAgICB0cnk6CiAgICAgICAgICAgICAgICAgICAgbHAgPSBmbG9hdChnZXRhdHRyKHNlZywgImF2Z19sb2dwcm9iIiwgMC4wKSBvciAwLjApCiAgICAgICAgICAgICAgICAgICAgbnMgPSBmbG9hdChnZXRhdHRyKHNlZywgIm5vX3NwZWVjaF9wcm9iIiwgMC4wKSBvciAwLjApCiAgICAgICAgICAgICAgICAgICAgdW5zdXJlID0gbHAgPCAtMC44NSBhbmQgbnMgPCAwLjQ1CiAgICAgICAgICAgICAgICBleGNlcHQgRXhjZXB0aW9uOgogICAgICAgICAgICAgICAgICAgIHVuc3VyZSA9IEZhbHNlCiAgICAgICAgICAgICAgICBpZiB1bnN1cmU6CiAgICAgICAgICAgICAgICAgICAgbG93ICs9IDEKICAgICAgICAgICAgICAgICMg56ys5LiJ6aG5IDEgPSDmi7/kuI3lh4bvvIjmj5Lku7blj6rmiorov5nnsbvmrrXpgIHmqKHlnovmoKHlr7nvvIznnIEgdG9rZW7vvIkKICAgICAgICAgICAgICAgIGdvdC5hcHBlbmQoW3JvdW5kKGZsb2F0KHNlZy5zdGFydCksIDIpLCB0ZXh0LCAxIGlmIHVuc3VyZSBlbHNlIDBdKQogICAgICAgICAgICByZXR1cm4gZ290LCBpbmZvLCBsb3cKCiAgICAgICAgdHJ5OgogICAgICAgICAgICBpdGVtcywgaW5mbywgbG93ID0gY29sbGVjdChUcnVlKQogICAgICAgIGV4Y2VwdCBFeGNlcHRpb24gYXMgZXhjOgogICAgICAgICAgICBtc2cgPSBzdHIoZXhjKQogICAgICAgICAgICBpZiBkZXZpY2UgPT0gImN1ZGEiIGFuZCByZS5zZWFyY2gociJjdWJsYXN8Y3Vkbm58Y2Fubm90IGJlIGxvYWRlZHxDVURBIiwgbXNnLCByZS5JKToKICAgICAgICAgICAgICAgIGZyb20gZmFzdGVyX3doaXNwZXIgaW1wb3J0IFdoaXNwZXJNb2RlbAogICAgICAgICAgICAgICAgbG9nKCJbYXNyXSBHUFUg6L2s5b2V5aSx6LSl77yM5pS5IENQVSDph43or5XvvJoiICsgbXNnWzoyMDBdKQogICAgICAgICAgICAgICAgbW9kZWwgPSBXaGlzcGVyTW9kZWwobW9kZWxfbmFtZSwgZGV2aWNlPSJjcHUiLCBjb21wdXRlX3R5cGU9ImludDgiKQogICAgICAgICAgICAgICAgZGV2aWNlLCBjb21wdXRlID0gImNwdSIsICJpbnQ4IgogICAgICAgICAgICAgICAgaXRlbXMsIGluZm8sIGxvdyA9IGNvbGxlY3QoVHJ1ZSkKICAgICAgICAgICAgZWxzZToKICAgICAgICAgICAgICAgIHJhaXNlCiAgICAgICAgdXNlZF92YWQgPSBUcnVlCiAgICAgICAgaWYgbm90IGl0ZW1zOgogICAgICAgICAgICBsb2coIlthc3JdIFZBRCDov4fmu6TlkI7msqHmnInor63pn7PvvIzlhbPmjokgVkFEIOWGjeivleS4gOasoSIpCiAgICAgICAgICAgIGl0ZW1zLCBpbmZvLCBsb3cgPSBjb2xsZWN0KEZhbHNlKQogICAgICAgICAgICB1c2VkX3ZhZCA9IEZhbHNlCiAgICAgICAgaXRlbXMgPSBtZXJnZShkcm9wX25vaXNlKGl0ZW1zKSkKICAgICAgICByZXR1cm4gewogICAgICAgICAgICAic2VnbWVudHMiOiBpdGVtcywKICAgICAgICAgICAgImxhbmd1YWdlIjogZ2V0YXR0cihpbmZvLCAibGFuZ3VhZ2UiLCAiIiksCiAgICAgICAgICAgICJkdXJhdGlvbiI6IHJvdW5kKGZsb2F0KGdldGF0dHIoaW5mbywgImR1cmF0aW9uIiwgMCkgb3IgMCksIDIpLAogICAgICAgICAgICAiY291bnQiOiBsZW4oaXRlbXMpLAogICAgICAgICAgICAidmFkIjogdXNlZF92YWQsCiAgICAgICAgICAgICJkZXZpY2UiOiBkZXZpY2UsCiAgICAgICAgICAgICJjb21wdXRlIjogY29tcHV0ZSwKICAgICAgICAgICAgIm1vZGVsIjogbW9kZWxfbmFtZSwKICAgICAgICAgICAgImxvd2NvbmYiOiBsb3csCiAgICAgICAgICAgICJwcm9tcHQiOiBib29sKHByb21wdCksCiAgICAgICAgfQogICAgZmluYWxseToKICAgICAgICBzaHV0aWwucm10cmVlKHRtcCwgaWdub3JlX2Vycm9ycz1UcnVlKQoKCmRlZiBzZXJ2ZSgpOgogICAgIiIi5bi46am75qih5byP77ya5LiA5qyh5Yqg6L295qih5Z6L77yM5LmL5ZCO55SoIEpTT04g6KGM5pS25Y+R77yI5o+S5Lu255Sf5oiQ56yU6K6w5pe25aSN55So77yM55yB5o6J5q+P5qyh5Yqg6L2955qEIDEwLTM1IOenku+8ieOAggoKICAgIHN0ZGluIOavj+ihjOS4gOS4quivt+axgiB7ImlkIjouLiwiY21kIjoidHJhbnNjcmliZSJ8Im9jciJ8InBpbmcifCJxdWl0IiwgLi4ufQogICAgc3Rkb3V0IOavj+ihjOS4gOS4quWTjeW6lO+8jOW4puWQjOagt+eahCBpZOOAggogICAgIiIiCiAgICBtb2RlbF9jYWNoZSA9IHt9CiAgICBvY3JfZW5naW5lID0gW05vbmVdCgogICAgZGVmIGdldF9vY3IoKToKICAgICAgICBpZiBvY3JfZW5naW5lWzBdIGlzIE5vbmU6CiAgICAgICAgICAgIGZyb20gcmFwaWRvY3Jfb25ueHJ1bnRpbWUgaW1wb3J0IFJhcGlkT0NSCiAgICAgICAgICAgIG9jcl9lbmdpbmVbMF0gPSBSYXBpZE9DUigpCiAgICAgICAgcmV0dXJuIG9jcl9lbmdpbmVbMF0KCiAgICBmb3IgcmF3IGluIHN5cy5zdGRpbjoKICAgICAgICBsaW5lID0gcmF3LnN0cmlwKCkKICAgICAgICBpZiBub3QgbGluZToKICAgICAgICAgICAgY29udGludWUKICAgICAgICByZXFfaWQgPSBOb25lCiAgICAgICAgdHJ5OgogICAgICAgICAgICByZXEgPSBqc29uLmxvYWRzKGxpbmUpCiAgICAgICAgICAgIHJlcV9pZCA9IHJlcS5nZXQoImlkIikKICAgICAgICAgICAgY21kID0gcmVxLmdldCgiY21kIikgb3IgIiIKICAgICAgICAgICAgaWYgY21kID09ICJxdWl0IjoKICAgICAgICAgICAgICAgIG91dCA9IHsib2siOiBUcnVlfQogICAgICAgICAgICBlbGlmIGNtZCA9PSAicGluZyI6CiAgICAgICAgICAgICAgICBvdXQgPSB7Im9rIjogVHJ1ZSwgIm1vZGVscyI6IGxpc3QobW9kZWxfY2FjaGUua2V5cygpKSwgIm9jciI6IG9jcl9lbmdpbmVbMF0gaXMgbm90IE5vbmV9CiAgICAgICAgICAgIGVsaWYgY21kID09ICJvY3IiOgogICAgICAgICAgICAgICAgaXRlbXMgPSBvY3JfZGlyKHJlcS5nZXQoImltYWdlcyIpIG9yIFtdLCBlbmdpbmU9Z2V0X29jcigpKQogICAgICAgICAgICAgICAgb3V0ID0geyJzZWdtZW50cyI6IGl0ZW1zLCAiZW5naW5lIjogInJhcGlkb2NyIiwgImNvdW50IjogbGVuKGl0ZW1zKX0KICAgICAgICAgICAgZWxpZiBjbWQgPT0gInRyYW5zY3JpYmUiOgogICAgICAgICAgICAgICAgb3V0ID0gdHJhbnNjcmliZV9qb2IocmVxLCBtb2RlbF9jYWNoZSkKICAgICAgICAgICAgZWxzZToKICAgICAgICAgICAgICAgIG91dCA9IHsiZXJyb3IiOiBmInVua25vd24gY21kOiB7Y21kfSJ9CiAgICAgICAgZXhjZXB0IEV4Y2VwdGlvbiBhcyBleGM6CiAgICAgICAgICAgIG91dCA9IHsiZXJyb3IiOiBzdHIoZXhjKX0KICAgICAgICAgICAgbG9nKGYiW3NlcnZlXVtlcnJvcl0ge2V4Y30iKQogICAgICAgIG91dFsiaWQiXSA9IHJlcV9pZAogICAgICAgIHByaW50KGpzb24uZHVtcHMob3V0LCBlbnN1cmVfYXNjaWk9RmFsc2UpLCBmbHVzaD1UcnVlKQogICAgICAgIGlmIHJlcV9pZCBpcyBub3QgTm9uZSBhbmQgaXNpbnN0YW5jZShsb2NhbHMoKS5nZXQoInJlcSIsIE5vbmUpLCBkaWN0KSBhbmQgcmVxLmdldCgiY21kIikgPT0gInF1aXQiOgogICAgICAgICAgICByZXR1cm4gMAogICAgcmV0dXJuIDAKCgpkZWYgbWFpbigpOgogICAgYXAgPSBhcmdwYXJzZS5Bcmd1bWVudFBhcnNlcigpCiAgICBhcC5hZGRfYXJndW1lbnQoIi0tdXJsIiwgZGVmYXVsdD0iIiwgaGVscD0i6KeG6aKR5Zyw5Z2A77yILS1vY3IgLyAtLXNlcnZlIOaooeW8j+S4i+WPr+ecgeeVpe+8iSIpCiAgICBhcC5hZGRfYXJndW1lbnQoIi0tb2NyIiwgYWN0aW9uPSJzdG9yZV90cnVlIiwgaGVscD0i5pys5ZywIE9DUiDmqKHlvI/vvJror7sgLS1pbWFnZXMg6YeM55qE5a2X5bmV5p2h5Zu+54mHIikKICAgIGFwLmFkZF9hcmd1bWVudCgiLS1zZXJ2ZSIsIGFjdGlvbj0ic3RvcmVfdHJ1ZSIsIGhlbHA9IuW4uOmpu+aooeW8j++8mnN0ZGluL3N0ZG91dCDmlLblj5EgSlNPTiDooYzvvIzmqKHlnovlj6rliqDovb3kuIDmrKEiKQogICAgYXAuYWRkX2FyZ3VtZW50KCItLWltYWdlcyIsIG5hcmdzPSIqIiwgZGVmYXVsdD1bXSwgaGVscD0iT0NSIOaooeW8j+imgeivu+eahOWbvueJh+i3r+W+hCIpCiAgICBhcC5hZGRfYXJndW1lbnQoIi0tbW9kZWwiLCBkZWZhdWx0PSJzbWFsbCIpCiAgICBhcC5hZGRfYXJndW1lbnQoIi0tbGFuZ3VhZ2UiLCBkZWZhdWx0PSIiKQogICAgYXAuYWRkX2FyZ3VtZW50KCItLXl0ZGxwIiwgZGVmYXVsdD0ieXQtZGxwIikKICAgIGFwLmFkZF9hcmd1bWVudCgiLS1jb29raWUiLCBkZWZhdWx0PSIiKQogICAgYXAuYWRkX2FyZ3VtZW50KCItLW1lZGlhLXVybCIsIGRlZmF1bHQ9IiIsIGhlbHA9IuaSreaUvuWZqOaKk+WIsOeahCBDRE4g55u06ZO+77yI5LyY5YWI5LqOIHl0LWRscO+8iSIpCiAgICBhcC5hZGRfYXJndW1lbnQoIi0tcmVmZXJlciIsIGRlZmF1bHQ9IiIpCiAgICBhcC5hZGRfYXJndW1lbnQoIi0tdGltZW91dCIsIHR5cGU9aW50LCBkZWZhdWx0PTE4MDApCiAgICBhcC5hZGRfYXJndW1lbnQoIi0tZGV2aWNlIiwgZGVmYXVsdD0iYXV0byIsIGhlbHA9ImF1dG8gLyBjdWRhIC8gY3B1IikKICAgIGFwLmFkZF9hcmd1bWVudCgiLS1wcm9tcHQiLCBkZWZhdWx0PSIiLCBoZWxwPSLng63or40v5pyv6K+t6KGo77yIaW5pdGlhbF9wcm9tcHTvvIzpmY3kvY7kuJPmnInlkI3or43plJnlrZfvvIkiKQogICAgYXAuYWRkX2FyZ3VtZW50KCItLWJlYW0iLCB0eXBlPWludCwgZGVmYXVsdD01KQogICAgYXJncyA9IGFwLnBhcnNlX2FyZ3MoKQoKICAgIGlmIGFyZ3Muc2VydmU6CiAgICAgICAgcmV0dXJuIHNlcnZlKCkKCiAgICAjIE9DUiDmqKHlvI/vvJrkuI3pnIDopoHkuIvovb3jgIHkuI3pnIDopoHmqKHlnovvvIznm7TmjqXor7vmj5Lku7boo4Hlpb3nmoTlm74KICAgIGlmIGFyZ3Mub2NyOgogICAgICAgIHRyeToKICAgICAgICAgICAgaXRlbXMgPSBvY3JfZGlyKGFyZ3MuaW1hZ2VzKQogICAgICAgICAgICBwcmludChqc29uLmR1bXBzKHsic2VnbWVudHMiOiBpdGVtcywgImVuZ2luZSI6ICJyYXBpZG9jciIsICJjb3VudCI6IGxlbihpdGVtcyl9LCBlbnN1cmVfYXNjaWk9RmFsc2UpKQogICAgICAgICAgICByZXR1cm4gMAogICAgICAgIGV4Y2VwdCBFeGNlcHRpb24gYXMgZXhjOgogICAgICAgICAgICBwcmludChqc29uLmR1bXBzKHsiZXJyb3IiOiBzdHIoZXhjKX0sIGVuc3VyZV9hc2NpaT1GYWxzZSkpCiAgICAgICAgICAgIGxvZyhmIltvY3JdW2Vycm9yXSB7ZXhjfSIpCiAgICAgICAgICAgIHJldHVybiAxCgogICAgaWYgbm90IGFyZ3MudXJsOgogICAgICAgIHByaW50KGpzb24uZHVtcHMoeyJlcnJvciI6ICLnvLrlsJEgLS11cmwifSwgZW5zdXJlX2FzY2lpPUZhbHNlKSkKICAgICAgICByZXR1cm4gMQoKICAgIHRyeToKICAgICAgICBwYXlsb2FkID0gdHJhbnNjcmliZV9qb2IoewogICAgICAgICAgICAidXJsIjogYXJncy51cmwsICJtZWRpYV91cmwiOiBhcmdzLm1lZGlhX3VybCwgInJlZmVyZXIiOiBhcmdzLnJlZmVyZXIsCiAgICAgICAgICAgICJjb29raWUiOiBhcmdzLmNvb2tpZSwgIm1vZGVsIjogYXJncy5tb2RlbCwgImxhbmd1YWdlIjogYXJncy5sYW5ndWFnZSwKICAgICAgICAgICAgImRldmljZSI6IGFyZ3MuZGV2aWNlLCAicHJvbXB0IjogYXJncy5wcm9tcHQsICJiZWFtIjogYXJncy5iZWFtLCAieXRkbHAiOiBhcmdzLnl0ZGxwLAogICAgICAgIH0pCiAgICAgICAgcHJpbnQoanNvbi5kdW1wcyhwYXlsb2FkLCBlbnN1cmVfYXNjaWk9RmFsc2UpKQogICAgICAgIHJldHVybiAwCiAgICBleGNlcHQgRXhjZXB0aW9uIGFzIGV4YzoKICAgICAgICBwcmludChqc29uLmR1bXBzKHsiZXJyb3IiOiBzdHIoZXhjKX0sIGVuc3VyZV9hc2NpaT1GYWxzZSkpCiAgICAgICAgbG9nKGYiW2Vycm9yXSB7ZXhjfSIpCiAgICAgICAgcmV0dXJuIDEKCgppZiBfX25hbWVfXyA9PSAiX19tYWluX18iOgogICAgc3lzLmV4aXQobWFpbigpKQ==";
/* EMBEDDED_ASR_BRIDGE_END */

// 抖音直链挑选：优先 h264 → play_addr → download_addr → 高码率，并过滤 CDN 占位视频
// （占位片 uuu_265.mp4 只有画面没音轨，喂给 ffmpeg 会报 Output file does not contain any stream）
const PICK_PLAY_SRC = `((v)=>{const o=[];const p=(u)=>{if(typeof u==="string"&&u.indexOf("http")===0&&u.indexOf("douyin-pc-web/")<0&&u.indexOf("/uuu_")<0&&o.indexOf(u)<0)o.push(u)};((v.play_addr_h264||{}).url_list||[]).forEach(p);((v.play_addr||{}).url_list||[]).forEach(p);((v.download_addr||{}).url_list||[]).forEach(p);(v.bit_rate||[]).slice().sort((a,b)=>Number(b.bit_rate||0)-Number(a.bit_rate||0)).forEach((br)=>((br.play_addr||{}).url_list||[]).forEach(p));return o[0]||""})`;
function isRealPlayUrl(u) {
  return typeof u === "string" && /^https?:/i.test(u) && u.indexOf("douyin-pc-web/") < 0 && u.indexOf("/uuu_") < 0;
}

/** 抖音直链缓存有效期：20 分钟内直接复用（抖音直链通常 1-2 小时后失效） */
const PLAY_CACHE_TTL = 20 * 60 * 1000;
/** 超过这个时间先返回旧直链秒开，同时在后台刷新 */
const PLAY_CACHE_SOFT = 5 * 60 * 1000;

const VIEW_TYPE_PLAYER = "vns-player";

/** 抖音 webview 用独立持久分区：登录态 / Cookie 跨重启保留 */
const DOUYIN_PARTITION = "persist:vns-douyin";
/** 网页阅读用的持久分区：在这里登录过的站点，抓正文时也能带上登录态 */
const WEB_PARTITION = "persist:vns-web";
/** 抓网页用的真实浏览器 UA（旧 UA 带 "Obsidian"，会被部分站点判成非浏览器直给登录页） */
const BROWSER_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36";
const LOGIN_WALL_RE = /(登录后(查看|阅读|可见|继续)|扫码登录|请先登录|继续阅读全文|关注后(可见|阅读)|完成安全验证|环境异常|verify you are human|sign in to continue|log in to continue|subscribe to (continue|read))/i;

/** 把可能永不 settle 的 Promise 包一层限时（返回 fallback 而不是抛错） */
function raceTimeout(p, ms, fallback) {
  return Promise.race([
    Promise.resolve(p).catch(() => fallback),
    new Promise((resolve) => setTimeout(() => resolve(fallback), ms)),
  ]);
}

/** 判断抓到的 HTML 是不是登录墙/空壳（正文太短，或出现登录相关字样） */
function looksLikeLoginWall(html) {
  const raw = String(html || "");
  if (!raw.trim()) return true;
  let text = "";
  try { text = htmlToText(raw); } catch (e) { text = raw; }
  const dense = String(text).replace(/\s+/g, "");
  if (dense.length < 240) return true;
  return LOGIN_WALL_RE.test(dense.slice(0, 8000));
}
/** 分享短链只有手机 UA 才会停在 iesdouyin 落地页，那里才有 canonical / itemId */
const VNS_UA_MOBILE = "Mozilla/5.0 (iPhone; CPU iPhone OS 16_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.6 Mobile/15E148 Safari/604.1";
const VIDEO_EXT = ["mp4", "webm", "mkv", "mov", "m4v", "ogv", "avi", "flv", "ts", "mp3", "m4a", "wav", "flac", "ogg"];
const BOOK_EXT = ["md", "txt", "epub"];
/** pdf.js + 自带阅读器外壳：tar → gzip → base64，由 build.mjs 内联 */
const PDFJS_BUNDLE_B64 = "__PDFJS_BUNDLE_B64__";
/* pdf.js 引擎包不再内联：这里只有「文件 → SHA-256」清单（构建时生成，约 16 KB）。
   真正的引擎从 pdfjs.pack / 本机目录 / 设置里的地址 / npm 镜像获取，逐个文件校验后落盘。 */
const PDFJS_FILES_SHA = JSON.parse("__PDFJS_FILES_SHA__");
const PDFJS_PACK_VERSION = 6;
const PDFJS_NPM_TARBALL = "pdfjs-dist/-/pdfjs-dist-6.5.438.tgz";

/** npm 的 pdfjs-dist tgz 里路径是 package/...，映射到我们插件目录的扁平布局 */
function pdfjsNpmRename(name) {
  const m = /^package\/(.+)$/.exec(name);
  if (!m) return "";
  const p = m[1];
  if (p === "build/pdf.min.mjs") return "pdf.min.mjs";
  if (p === "build/pdf.worker.min.mjs") return "pdf.worker.min.mjs";
  if (p === "build/pdf_viewer.css") return "pdf_viewer.css";
  if (p === "web/pdf_viewer.mjs") return "pdf_viewer.mjs";
  if (/^(cmaps|standard_fonts|wasm|iccs)\//.test(p)) return p;
  return "";
}
/** 本地文件选择器允许的类型：音视频 + 文档 */
const DOC_EXT = ["md", "markdown", "txt", "pdf", "epub", "doc", "docx", "rtf"];
const LOCAL_OPEN_EXT = VIDEO_EXT.concat(DOC_EXT);
const DOC_TEXT_EXT = ["md", "markdown", "txt"];

/* ============================ utils ============================ */

function pad2(n) { return String(n).padStart(2, "0"); }

/** 把模型返回的 Markdown 拆成「概要 / 要点」两段 */
function splitSummary(md) {
  const src = String(md || "");
  const grab = (name) => {
    const re = new RegExp(`##\\s*${name}\\s*\\n([\\s\\S]*?)(?=\\n##\\s|$)`);
    const m = src.match(re);
    return m ? m[1].trim() : "";
  };
  let overview = grab("概要");
  let points = grab("要点");
  // 模型没按格式来时，整体当作概要
  if (!overview && !points && src.trim()) overview = src.trim();
  return { overview, points };
}

/** 把深度笔记的 Markdown 按 ## 标题切成若干节（get(name) 取内容，缺省返回空串） */
function splitSections(md) {
  const src = String(md || "").replace(/\r\n/g, "\n");
  const order = [];
  const map = {};
  const re = /^##\s+(.+?)\s*$/gm;
  let m;
  let last = null;
  let bodyAt = 0;
  while ((m = re.exec(src))) {
    if (last) map[last] = src.slice(bodyAt, m.index).trim();
    last = m[1].trim();
    bodyAt = re.lastIndex;
    order.push(last);
  }
  if (last) map[last] = src.slice(bodyAt).trim();
  return {
    order,
    map,
    get(...names) {
      for (const n of names) if (map[n]) return map[n];
      return "";
    },
  };
}

/** B站 qn → 中文画质名 */
function biliQualityLabel(qn) {
  const map = {
    127: "8K 超高清", 126: "杜比视界", 125: "HDR 真彩", 120: "4K 超清",
    116: "1080P60 高帧率", 112: "1080P+ 高码率", 80: "1080P 高清",
    74: "720P60 高帧率", 64: "720P 准高清", 32: "480P 清晰", 16: "360P 流畅", 6: "240P 极速",
  };
  return map[qn] || `画质 ${qn}`;
}

function fmtTime(sec) {
  sec = Math.max(0, Math.floor(sec || 0));
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  return h > 0 ? `${h}:${pad2(m)}:${pad2(s)}` : `${m}:${pad2(s)}`;
}

/** 习惯统计里那些命令 id 的中文名（AI 分析时给模型读得懂的标签） */
const HABIT_LABELS = {
  "open-player": "打开播放器",
  "import-link": "贴链接生成笔记",
  "import-clipboard": "从剪贴板生成笔记",
  "add-timestamp": "打时间戳",
  "summarize-note": "模型总结当前笔记",
  "translate-note": "翻译当前笔记",
  "ocr-image": "图片 OCR",
  "make-canvas": "生成 Canvas",
  "distill-book": "拆书",
  "enrich-clippings": "补全旧剪藏",
  "write-habits": "生成使用习惯笔记",
  "habit-feedback": "写反馈邮件（附使用习惯）",
  "open-fav-hub": "打开我的收藏",
  "open-fav-gallery": "抖音收藏选片",
  "open-bili-fav": "B站收藏选片",
  "upgrade-douyin-notes": "抖音笔记补播放器",
  "sync-douyin-fav": "抖音一键同步收藏",
  "douyin-cookie": "抓抖音 Cookie",
  "player-load": "加载视频",
  timestamp: "播放器里打时间戳",
  "bili-fav-play": "播放 B站 收藏视频",
  "jump-timestamp": "点时间戳跳转",
};

/** 用 Obsidian 自带（lucide）图标画播放器控件——▶/⏸/🔊 这类字形和整体风格不统一 */
function setCtlIcon(el, name) {
  if (!el) return;
  const fallback = name === "pause" ? "⏸" : name === "play" ? "▶"
    : (name === "volume-x" || name === "volume-1") ? "🔈" : name === "volume-2" ? "🔊"
    : name === "minimize" ? "⛶" : name === "maximize" ? "⛶" : name === "chevron-down" ? "▾" : "•";
  try {
    el.empty();
    obsidian.setIcon(el, name);
    if (el.querySelector && !el.querySelector("svg")) el.setText(fallback);
  } catch (e) {
    try { el.setText(fallback); } catch (e2) { /* ignore */ }
  }
}

/** 图标 + 文字按钮：图标走 lucide，文字包在 .vns-btn-label 里便于后续 setText */
function vnsButton(parent, label, cls, icon) {
  const b = parent.createEl("button", { cls: `vns-btn ${cls || ""}` });
  if (icon) {
    const ic = b.createSpan({ cls: "vns-btn-icon" });
    setCtlIcon(ic, icon);
  }
  if (label) b.createSpan({ cls: "vns-btn-label", text: label });
  return b;
}

/** 复制到剪贴板（Electron 剪贴板 → execCommand 兜底），返回是否成功 */
async function copyTextToClipboard(text) {
  const value = String(text == null ? "" : text);
  if (!value) return false;
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(value);
      return true;
    }
  } catch (e) { /* 掉到兜底 */ }
  try {
    const ta = document.createElement("textarea");
    ta.value = value;
    ta.style.cssText = "position:fixed;left:-9999px;top:0";
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    ta.remove();
    return !!ok;
  } catch (e) { return false; }
}

function decodeEnt(str) {
  return String(str)
    .replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&")
    .replace(/&#(\d+);/g, (_, d) => String.fromCharCode(parseInt(d, 10)))
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCharCode(parseInt(h, 16)));
}

function htmlToText(html) {
  let s = String(html || "");
  s = s.replace(/<!--[\s\S]*?-->/g, "");
  s = s.replace(/<(script|style|noscript|svg|head)[\s\S]*?<\/\1>/gi, "");
  s = s.replace(/<br\s*\/?>/gi, "\n");
  s = s.replace(/<\/(p|div|li|h[1-6]|tr|section|article|blockquote)>/gi, "\n\n");
  s = s.replace(/<li[^>]*>/gi, "- ");
  s = s.replace(/<[^>]+>/g, "");
  s = decodeEnt(s);
  s = s.replace(/[ \t\u00a0]+/g, " ");
  s = s.replace(/\n{3,}/g, "\n\n");
  return s.trim();
}

/* 常见站点的正文容器：命中就用它，避免把导航/推荐/评论一起抄进笔记 */
const MAIN_SELECTORS = [
  "#js_content",              // 微信公众号
  "#content_views",           // CSDN
  ".rich_media_content",      // 公众号旧版
  "#article_content",         // CSDN 旧版
  "article",
  "[itemprop='articleBody']",
  ".article-content",
  ".article_content",
  ".post-content",
  ".entry-content",
  ".markdown-body",           // GitHub / 掘金
  ".RichText",
  "main",
];
/* 这些块一律不参与正文：导航、推荐、评论、广告、赞赏、分页… */
const JUNK_SELECTOR = [
  "script", "style", "noscript", "iframe", "form", "nav", "header", "footer", "aside", "svg", "button",
  "[class*=comment]", "[id*=comment]", "[class*=related]", "[class*=recommend]", "[class*=sidebar]",
  "[class*=share]", "[class*=advert]", "[class*=reward]", "[class*=subscribe]", "[class*=breadcrumb]",
  "[class*=toolbar]", "[class*=pagination]", "[class*=pager]", "[class*=footer]", "[class*=header]",
  "[class*=copyright]", "[class*=follow]", "[class*=qrcode]", "[class*=app-download]",
].join(",");

/**
 * 只取正文：先按站点选择器命中，再退回「段落密度 - 链接密度」打分。
 * 返回纯文本；环境里没有 DOMParser 时返回空串，由调用方回退到 htmlToText。
 */
function extractMainText(html) {
  const raw = String(html || "");
  if (!raw.trim()) return "";
  if (typeof DOMParser === "undefined" || typeof document === "undefined") return "";
  let doc = null;
  try { doc = new DOMParser().parseFromString(raw, "text/html"); } catch (e) { return ""; }
  const body = doc && doc.body;
  if (!body) return "";
  const density = (el) => String(el.textContent || "").replace(/\s+/g, "").length;

  let target = null;
  for (const sel of MAIN_SELECTORS) {
    let el = null;
    try { el = body.querySelector(sel); } catch (e) { el = null; }
    if (el && density(el) > 200) { target = el; break; }
  }
  if (!target) {
    let best = null;
    let bestScore = 0;
    const cands = [body].concat(Array.from(body.querySelectorAll("article, main, div, section")));
    for (const el of cands) {
      const text = density(el);
      if (text < 200) continue;
      let linkLen = 0;
      for (const a of Array.from(el.querySelectorAll("a"))) linkLen += String(a.textContent || "").length;
      const score = text - linkLen * 2;
      if (score > bestScore) { bestScore = score; best = el; }
    }
    target = best;
  }
  if (!target) return "";
  let clone = null;
  try { clone = target.cloneNode(true); } catch (e) { return ""; }
  try { Array.from(clone.querySelectorAll(JUNK_SELECTOR)).forEach((n) => { try { n.remove(); } catch (e2) { /* ignore */ } }); } catch (e) { /* ignore */ }
  const text = String(clone.textContent || "");
  const amT = extractArticleMeta(raw);
  const flat = text.replace(/\n{3,}/g, "\n\n").replace(/[ \t\u00a0]+/g, " ").trim();
  const headT = [amT.title, amT.author ? `作者：${amT.author}` : ""].filter(Boolean).join("\n");
  return headT ? `${headT}\n\n${flat}` : flat;
}

/**
 * 阅读视图里第三方 HTML 的样式表：放进 Shadow DOM，双向隔离。
 * 只依赖继承进来的主题变量，所以深/浅主题都能对。
 */
// 深度笔记内置提示词模板（视频带时间戳版 / 文章版）——设置页为空时回显这套，生成时也用它
// 1.2.2：行动清单整节删除；「章节」和「要点」内容重复，并成一节带时间戳的要点
const DEFAULT_PROMPT_DEEP_TS =
  "请只输出下面这些小节（没有内容的小节整节省略，不要写「无」）：\n" +
  "## 概要\n3-5 句：主题是什么、结论是什么、能解决什么问题。让人不看视频也能明白。\n" +
  "## 要点\n6-10 条，按讲解顺序，每条 `- [mm:ss] 小标题 — 具体观点/步骤/数字/结论`；时间必须取自材料里出现过的 [mm:ss]，不要编造；禁止「介绍了…」这类空话。\n" +
  "## 概念\n2-6 行，每行 `- **术语**：一句话解释`（材料里出现的工具、方法、专有名词）。\n" +
  "## 金句\n1-4 行，每行 `> 原话`（值得原样保留的判断或结论，必须是材料里的原话）。";
const DEFAULT_PROMPT_DEEP_ARTICLE =
  "请只输出下面这些小节（没有内容的小节整节省略）：\n" +
  "## 概要\n2-4 句：这段内容到底在讲什么。\n" +
  "## 要点\n4-8 条，每条具体到观点/步骤/结论，禁止「介绍了…」。\n" +
  "## 概念\n2-6 行，每行 `- **术语**：一句话解释`。";
// 1.2.2 之前的内置模板：只用来识别「设置里存的其实还是旧内置模板」
const OLD_PROMPT_DEEP_TS =
  "## 章节\n3-8 行，每行 `- [mm:ss] 小标题 — 一句话说明这一段讲了什么`，时间必须取自材料里出现过的 [mm:ss]，不要编造。\n" +
  "## 要点\n6-10 条，每条 1-2 句，写具体观点/步骤/数字/结论，禁止「介绍了…」这类空话；每条以 [mm:ss] 开头，时间只能取自材料。\n";
const OLD_PROMPT_DEEP_ARTICLE = "## 要点\n4-8 条，每条具体到观点/步骤/结论，禁止「介绍了…」。\n";
const OLD_PROMPT_TAIL = "\n## 行动清单\n2-5 行，每行 `- 看完能直接做的动作`。";

/** 1.2.2 模板迁移：设置里存的还是旧内置模板（原样，或只删过行动清单）就清空、改用新模板；自己改过的原样保留 */
function migratePromptTemplates(settings) {
  if (settings.promptMerged === true) return false;
  settings.promptMerged = true;
  const norm = (s) => String(s || "").replace(/\s+/g, "");
  const heads = {
    promptDeep: "请只输出下面这些小节（没有内容的小节整节省略，不要写「无」）：\n## 概要\n3-5 句：主题是什么、结论是什么、能解决什么问题。让人不看视频也能明白。\n",
    promptDeepArticle: "请只输出下面这些小节（没有内容的小节整节省略）：\n## 概要\n2-4 句：这段内容到底在讲什么。\n",
  };
  const olds = {
    promptDeep: [OLD_PROMPT_DEEP_TS, "## 概念\n2-6 行，每行 `- **术语**：一句话解释`（材料里出现的工具、方法、专有名词）。\n## 金句\n1-4 行，每行 `> 原话`（值得原样保留的判断或结论，必须是材料里的原话）。"],
    promptDeepArticle: [OLD_PROMPT_DEEP_ARTICLE, "## 概念\n2-6 行，每行 `- **术语**：一句话解释`。"],
  };
  let changed = false;
  for (const key of Object.keys(heads)) {
    const v = norm(settings[key]);
    const full = norm(heads[key] + olds[key].join("\n"));
    if (v && (v === norm(full + OLD_PROMPT_TAIL) || v === full)) { settings[key] = ""; changed = true; }
  }
  return changed;
}
const WHISPER_MODELS = [
  ["tiny", "tiny（最快，约 75 MB，准确率低）"],
  ["base", "base（约 145 MB）"],
  ["small", "small（默认，约 480 MB，速度与准确率平衡）"],
  ["medium", "medium（约 1.5 GB）"],
  ["large-v3", "large-v3（约 3 GB，最准，建议 GPU）"],
];
const WHISPER_DEVICES = [
  ["auto", "自动（有 NVIDIA 就用 GPU）"],
  ["cuda", "GPU（CUDA）"],
  ["cpu", "CPU（兼容性最好）"],
];
const WHISPER_LANGS = [
["", "自动检测"],
["zh", "中文"],
["en", "英文"],
["ja", "日文"],
["ko", "韩文"],
["es", "西班牙语"],
["fr", "法语"],
["de", "德语"],
["ru", "俄语"],
    ];
const READER_SHADOW_CSS = [
  ":host { display: block; }",
  ".vns-doc-host { color: var(--text-normal); font-size: var(--vns-reader-font, 15px); line-height: 1.85; font-family: var(--font-text); word-break: break-word; }",
  ".vns-doc-host * { color: inherit; -webkit-text-fill-color: currentColor; background-color: transparent; background-image: none; opacity: 1; text-shadow: none; filter: none; }",
  ".vns-doc-host a { color: var(--link-color); text-decoration: none; cursor: pointer; }",
  ".vns-doc-host a:hover { text-decoration: underline; }",
  ".vns-doc-host img { max-width: 100%; height: auto; border-radius: 6px; }",
  ".vns-doc-host h1, .vns-doc-host h2, .vns-doc-host h3, .vns-doc-host h4 { line-height: 1.4; margin: 1.4em 0 .6em; }",
  ".vns-doc-host p { margin: 0 0 1em; }",
  ".vns-doc-host blockquote { margin: 1em 0; padding-left: 12px; border-left: 3px solid var(--background-modifier-border); color: var(--text-muted); }",
  ".vns-doc-host pre { background: var(--background-secondary) !important; padding: 12px; border-radius: 8px; overflow-x: auto; }",
  ".vns-doc-host code { color: var(--code-normal, var(--text-normal)); background: transparent; }",
  ".vns-doc-host pre code { color: var(--text-normal); }",
  ".vns-doc-host table { border-collapse: collapse; width: 100%; margin: 1em 0; }",
  ".vns-doc-host th, .vns-doc-host td { border: 1px solid var(--background-modifier-border); padding: 6px 10px; color: var(--text-normal); }",
  ".vns-doc-tip { color: var(--text-muted); font-size: .9em; padding: 12px 0; }",
  ".vns-doc-title { font-size: 1.6em; line-height: 1.35; margin: 0 0 .4em; font-weight: 700; }",
  ".vns-doc-byline { color: var(--text-muted); font-size: .88em; margin: 0 0 1.6em; padding-bottom: .8em; border-bottom: 1px solid var(--background-modifier-border); }",
].join("\n");

function escapeHtml(t) {
  return String(t || "")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * 从整页 HTML 里取标题 / 作者 / 发布时间。
 * 正文容器里通常没有这三样（标题在容器外，作者在导航区），所以要单独抽。
 */
function extractArticleMeta(html) {
  const raw = String(html || "");
  const empty = { title: "", author: "", published: "" };
  if (!raw.trim()) return empty;
  const pick = (re) => { const m = raw.match(re); return m ? decodeEnt(m[1]).trim() : ""; };
  const textOf = (re) => {
    const m = raw.match(re);
    if (!m) return "";
    return decodeEnt(String(m[1]).replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
  };
  const title = pick(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)/i)
    || pick(/<meta[^>]+name=["']twitter:title["'][^>]+content=["']([^"']+)/i)
    || textOf(/<[^>]+id=["']activity-name["'][^>]*>([\s\S]*?)<\//i)
    || textOf(/<h1[^>]*>([\s\S]*?)<\/h1>/i)
    || pick(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const author = pick(/<meta[^>]+name=["']author["'][^>]+content=["']([^"']+)/i)
    || pick(/<meta[^>]+property=["']article:author["'][^>]+content=["']([^"']+)/i)
    || textOf(/<[^>]+id=["']js_name["'][^>]*>([\s\S]*?)<\//i)
    || textOf(/<[^>]+class=["'][^"']*(?:author-name|article-author|author__name|byline)[^"']*["'][^>]*>([\s\S]*?)<\//i)
    || pick(/<meta[^>]+property=["']og:site_name["'][^>]+content=["']([^"']+)/i);
  const published = pick(/<meta[^>]+property=["']article:published_time["'][^>]+content=["']([^"']+)/i)
    || pick(/<meta[^>]+itemprop=["']datePublished["'][^>]+content=["']([^"']+)/i)
    || pick(/<time[^>]+datetime=["']([^"']+)/i);
  return { title, author, published };
}

/** 相对地址补全成绝对地址（阅读视图按正文渲染时要能加载图片） */
function absUrl(u, base) {
  const s = String(u || "").trim();
  if (!s) return s;
  if (/^(data:|blob:|https?:|file:)/i.test(s)) return s;
  try { return new URL(s, base).href; } catch (e) { return s; }
}

/**
 * 只取正文，但保留结构（段落/标题/图片/代码）。
 * 交给阅读视图用；注入前会剔掉脚本、事件属性与 javascript: 链接。
 */
function extractMainHtml(html, baseUrl) {
  const raw = String(html || "");
  if (!raw.trim()) return "";
  if (typeof DOMParser === "undefined" || typeof document === "undefined") return "";
  let doc = null;
  try { doc = new DOMParser().parseFromString(raw, "text/html"); } catch (e) { return ""; }
  const body = doc && doc.body;
  if (!body) return "";
  const density = (el) => String(el.textContent || "").replace(/\s+/g, "").length;

  let target = null;
  for (const sel of MAIN_SELECTORS) {
    let el = null;
    try { el = body.querySelector(sel); } catch (e) { el = null; }
    if (el && density(el) > 200) { target = el; break; }
  }
  if (!target) {
    let best = null;
    let bestScore = 0;
    const cands = [body].concat(Array.from(body.querySelectorAll("article, main, div, section")));
    for (const el of cands) {
      const text = density(el);
      if (text < 200) continue;
      let linkLen = 0;
      for (const a of Array.from(el.querySelectorAll("a"))) linkLen += String(a.textContent || "").length;
      const score = text - linkLen * 2;
      if (score > bestScore) { bestScore = score; best = el; }
    }
    target = best;
  }
  if (!target) return "";
  let clone = null;
  try { clone = target.cloneNode(true); } catch (e) { return ""; }
  try { Array.from(clone.querySelectorAll(JUNK_SELECTOR)).forEach((n) => { try { n.remove(); } catch (e2) { /* ignore */ } }); } catch (e) { /* ignore */ }
  // 结构性标签一律去掉，避免外部页面影响 Obsidian 自身的样式与行为
  try {
    Array.from(clone.querySelectorAll("script,style,noscript,iframe,object,embed,link,meta,form,input,textarea,select,button,svg,video,audio,canvas"))
      .forEach((n) => { try { n.remove(); } catch (e2) { /* ignore */ } });
  } catch (e) { /* ignore */ }
  // 属性清洗：去事件、去 javascript:、补绝对地址
  try {
    for (const el of Array.from(clone.querySelectorAll("*"))) {
      for (const attr of Array.from(el.attributes || [])) {
        const name = String(attr.name || "").toLowerCase();
        if (name.startsWith("on") || name === "srcdoc" || name === "srcset" || name === "integrity") {
          try { el.removeAttribute(attr.name); } catch (e2) { /* ignore */ }
        }
      }
      const href = el.getAttribute && el.getAttribute("href");
      if (href) {
        if (/^\s*(javascript|data):/i.test(href)) el.removeAttribute("href");
        else if (!href.startsWith("#")) el.setAttribute("href", absUrl(href, baseUrl));
      }
      const src = el.getAttribute && el.getAttribute("src");
      if (src) {
        if (/^\s*javascript:/i.test(src)) el.removeAttribute("src");
        else el.setAttribute("src", absUrl(src, baseUrl));
      }
      // 内联样式一律剥掉：站点常带 position:fixed 的透明遮罩或 height:100vh;overflow:hidden 的容器，
      // 会把阅读器盖住（表现为「内容卡住、点击没反应」）
      if (el.removeAttribute && el.hasAttribute && el.hasAttribute("style")) el.removeAttribute("style");
    }
  } catch (e) { /* ignore */ }
  const am = extractArticleMeta(raw);
  const headParts = [];
  if (am.title) headParts.push(`<h1 class="vns-doc-title">${escapeHtml(am.title)}</h1>`);
  const byline = [am.author, am.published ? String(am.published).slice(0, 10) : ""].filter(Boolean).join(" · ");
  if (byline) headParts.push(`<div class="vns-doc-byline">${escapeHtml(byline)}</div>`);
  return (headParts.join("") + String(clone.innerHTML || "").trim()).trim();
}

function slug(name) {
  return String(name || "untitled")
    .replace(/[\\/:*?"<>|#^\[\]\r\n\t]/g, " ")
    .replace(/\s+/g, " ").trim().slice(0, 80) || "untitled";
}

function fmValue(v) {
  if (v === null || v === undefined) return '""';
  const s = String(v).replace(/"/g, "'").replace(/\r?\n/g, " ");
  return `"${s}"`;
}

/** 归一化后的平台名，写进 frontmatter 供 Dataview / Bases 分组 */
function platformOf(link) {
  const kind = (link && link.kind) || "";
  if (kind === "bilibili") return "bilibili";
  if (kind === "douyin") return "douyin";
  if (kind === "youtube") return "youtube";
  if (kind === "weixin") return "weixin";
  if (kind === "file") return "local";
  const u = String((link && link.url) || "");
  if (/bilibili\.com/i.test(u)) return "bilibili";
  if (/douyin\.com|iesdouyin/i.test(u)) return "douyin";
  if (/youtu\.?be/i.test(u)) return "youtube";
  if (/mp\.weixin\.qq\.com/i.test(u)) return "weixin";
  return "";
}

/** 视频地址的归一化键：去掉时间戳/追踪参数、统一小写域名、去尾斜杠。
 * 索引写入与重建都走这里，否则同一视频带 ?t= 或尾斜杠会被当成两条，重复生成笔记。
 */
function canonicalUrl(raw) {
  const s = String(raw || "").trim();
  if (!s) return "";
  try {
    const u = new URL(s);
    u.hash = "";
    u.hostname = u.hostname.toLowerCase();
    // 只留下能定位视频的参数，其余（t/spm/share_* 等）全部丢掉
    const keep = new Set(["v", "bvid", "aid", "p", "modal_id", "list"]);
    const kept = [];
    for (const [k, v] of u.searchParams) if (keep.has(k)) kept.push([k, v]);
    u.search = "";
    for (const [k, v] of kept) u.searchParams.append(k, v);
    let out = u.toString();
    out = out.replace(/\/+$/, "");
    return out;
  } catch (e) {
    return s.replace(/[?#].*$/, "").replace(/\/+$/, "").toLowerCase();
  }
}

const VTT_TS = /(\d+):(\d+):(\d+)[.,](\d+)/;
const VTT_META = /^(WEBVTT|NOTE|Kind:|Language:)/;
const VTT_IDX = /^\d+$/;
const VTT_TAG = /<[^>]+>/g;

function parseVtt(text) {
  const out = [];
  const seen = new Set();
  let t = 0;
  const rows = String(text || "").split(/\r?\n/);
  for (let k = 0; k < rows.length; k += 1) {
    const line = rows[k].trim();
    if (line.indexOf("-->") >= 0) {
      const m = VTT_TS.exec(line);
      if (m) t = (+m[1]) * 3600 + (+m[2]) * 60 + (+m[3]) + (+m[4]) / 1000;
      continue;
    }
    if (!line) continue;
    if (VTT_IDX.test(line) || VTT_META.test(line)) continue;
    let clean = line.indexOf("<") >= 0 ? line.replace(VTT_TAG, "") : line;
    if (clean.indexOf("&") >= 0) clean = decodeEnt(clean);
    clean = clean.trim();
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    out.push([t, clean]);
  }
  return out;
}

function mergeLines(items, minChars = 24, maxGap = 8, maxChars = 140) {
  const merged = [];
  for (const [start, text] of items) {
    if (merged.length) {
      const [lastStart, lastText] = merged[merged.length - 1];
      const ended = /[。？！?!.；;]$/.test(lastText) && lastText.length >= minChars;
      if (!ended && lastText.length < maxChars && lastText.length < minChars * 4 &&
          start - lastStart <= maxGap && lastText.length + text.length <= maxChars) {
        merged[merged.length - 1] = [lastStart, `${lastText} ${text}`.trim()];
        continue;
      }
    }
    merged.push([start, text]);
  }
  return merged;
}

/**
 * 从「分享文案」里挖出链接：
 *   "7.43 复制打开抖音，看看【xxx的作品】… https://v.douyin.com/iRNBho6u/ 复制此链接…"
 *   "v.douyin.com/iRNBho6u/"（没写 http）
 * 同时去掉链接尾巴上粘住的中文标点。
 */
function extractUrl(raw) {
  let s = String(raw || "").trim();
  if (!s) return s;
  const tail = /[\s，。！？、；：""''（）【】…《》<>]+$/u;
  if (/^(https?:\/\/|obsidian:\/\/|file:\/\/)/i.test(s)) {
    const lead = s.match(/^(https?:\/\/|obsidian:\/\/|file:\/\/)[^\s，。！？、；：""''（）【】…《》<>]+/i);
    return lead ? lead[0] : s;
  }
  const full = s.match(/https?:\/\/[^\s，。！？、；：""''（）【】…《》<>]+/i);
  if (full) return full[0].replace(tail, "");
  const bare = s.match(/(?:v\.douyin\.com|v\.iesdouyin\.com|www\.douyin\.com|douyin\.com|b23\.tv|bili2233\.cn|bilibili\.com|youtu\.be|youtube\.com|pan\.baidu\.com|aliyundrive\.com|alipan\.com|pan\.quark\.cn|123pan\.com|pan\.xunlei\.com|cloud\.189\.cn)\/[^\s，。！？、；：""''（）【】…《》<>]+/i);
  if (bare) return `https://${bare[0].replace(tail, "")}`;
  return s.replace(tail, "");
}

/**
 * 转录结果质量闸门：几十秒以上的视频只识别出一两段、总共几个字，基本是拿到了占位片或广告音轨
 * （实测出现过整段只有 "ooo" 的情况，时间戳和笔记会因此全空）。
 */
function transcriptLooksBad(rows, durSec) {
  const sec = Number(durSec) || 0;
  if (!rows || !rows.length) return false;      // 空结果走原来的「0 段」分支，不算这里
  if (sec < 30) return false;                     // 太短的视频，一两段是正常的
  const chars = rows.reduce((n, r) => n + String((r && r[1]) || "").length, 0);
  return rows.length <= 2 && chars < 16;
}

/**
 * 把 m3u8 里的每个地址改写成走本机代理的地址。
 * hls.js 只需要连本机，跨域和 Cookie 都由 Node 侧代劳；相对地址按 baseUrl 解析。
 */
function rewriteHlsPlaylist(text, baseUrl, wrap) {
  const abs = (raw) => {
    try { return wrap(new URL(raw, baseUrl).href); } catch (e) { return raw; }
  };
  return String(text || "").split(/\r?\n/).map((line) => {
    const s = line.trim();
    if (!s) return line;
    if (s.startsWith("#")) return s.replace(/URI="([^"]+)"/g, (m0, uri) => `URI="${abs(uri)}"`);
    return abs(s);
  }).join("\n");
}

/** 网盘站点名（用于卡片标题，没必要为它单独去抓页面） */
function netdiskSite(url) {
  const u = String(url || "");
  if (/pan\.baidu\.com/i.test(u)) return "百度网盘";
  if (/aliyundrive\.com|alipan\.com/i.test(u)) return "阿里云盘";
  if (/pan\.quark\.cn/i.test(u)) return "夸克网盘";
  if (/123pan\.com/i.test(u)) return "123 云盘";
  if (/pan\.xunlei\.com/i.test(u)) return "迅雷云盘";
  if (/cloud\.189\.cn/i.test(u)) return "天翼云盘";
  return "网盘";
}

/**
 * 网盘分享链接：把「提取码」统一挂到 ?pwd= 上。
 * 百度分享页是 JS 列表页，正文抓不到；但 URL 上带 pwd 时它自己会解锁，
 * 所以在链接里带上提取码就等于替用户点了一次「提交」。
 * 提取码常见于：?pwd=abcd / #pwd=abcd / 分享文案里的「提取码：abcd」。
 */
function netdiskShare(raw) {
  const text = String(raw || "");
  const url = extractUrl(text) || text;
  // 网盘的「在线播放」地址把文件路径放在 hash 里（#/video?path=…），不能像分享链接那样把 hash 切掉，
  // 否则路径丢了，页面根本不知道要播哪个文件
  const isPlay = /\/play\/video/i.test(url);
  const m = /[?&#]pwd=([0-9a-zA-Z]{4,8})/i.exec(url)
    || /(?:提取码|密码|pwd)\s*[:：=]?\s*([0-9a-zA-Z]{4,8})/i.exec(text);
  const pwd = m ? m[1] : "";
  // 分享文案里的「通过网盘分享的文件：xxx.mp4」直接给出文件名，省一次页面等待
  const named = /文件\s*[:：]\s*([^\n\r]+?\.(?:mp4|mkv|mov|m4v|avi|ts|flv|webm))/i.exec(text);
  const name = named ? named[1].trim() : "";
  const clean = isPlay ? url : url.split("#")[0];
  if (!pwd || /[?&]pwd=/i.test(clean)) return { url: clean, pwd, name };
  return { url: `${clean}${clean.includes("?") ? "&" : "?"}pwd=${pwd}`, pwd, name };
}

/** 从抖音文案里挑一句像标题的（跳过纯链接行、去掉话题/艾特标签） */
function douyinTitleFromDesc(desc) {
  const rows = String(desc || "").split(/[\n\r]+/).map((x) => x.trim());
  for (const r of rows) {
    if (r.length < 6 || /^https?:/i.test(r)) continue;
    // 去掉话题/艾特标签与夹带的链接，避免把 URL 当标题
    const t = r.replace(/[#@]\S*/g, "").replace(/https?:\/\/\S+/g, "").trim();
    if (t.length >= 6 && !/^https?:\/\//i.test(t)) return t.slice(0, 60);
  }
  return "";
}

/** 从各种抖音链接形态里取视频 id：/video/、/note/、/slides/、/share/video/、?modal_id=、?vid= */
function douyinIdOf(rawUrl) {
  const u = String(rawUrl || "");
  if (!/(?:^|[.\/])(?:douyin|iesdouyin)\.com\//i.test(u)) return "";
  let m = u.match(/\/(?:share\/)?(?:video|note|slides)\/(\d{10,})/);
  if (m) return m[1];
  m = u.match(/[?&]modal_id=(\d{10,})/);
  if (m) return m[1];
  m = u.match(/[?&]vid=(\d{10,})/);
  if (m) return m[1];
  return "";
}

/** 本地文件按扩展名给 Content-Type，<video>/<audio> 才肯解 */
function mimeForPath(p) {
  const ext = String(p || "").split(".").pop().toLowerCase();
  const map = {
    mp4: "video/mp4", m4v: "video/mp4", mov: "video/mp4", webm: "video/webm", mkv: "video/x-matroska", avi: "video/x-msvideo",
    mp3: "audio/mpeg", m4a: "audio/mp4", aac: "audio/aac", flac: "audio/flac", wav: "audio/wav", ogg: "audio/ogg", opus: "audio/ogg",
  };
  return map[ext] || "application/octet-stream";
}

function detectLink(raw) {
  const url = extractUrl(raw);
  let m;
  if ((m = url.match(/bilibili\.com\/video\/(BV[0-9A-Za-z]{6,})/))) {
    const p = url.match(/[?&]p=(\d+)/);
    return { kind: "bilibili", id: m[1], page: p ? +p[1] : 1, url };
  }
  if ((m = url.match(/youtube\.com\/(?:watch\?.*v=|shorts\/)([0-9A-Za-z_-]{11})/)) ||
      (m = url.match(/youtu\.be\/([0-9A-Za-z_-]{11})/))) {
    return { kind: "youtube", id: m[1], url };
  }
  const dyId = douyinIdOf(url);
  if (dyId) return { kind: "douyin", id: dyId, url: `https://www.douyin.com/video/${dyId}`, pageUrl: url };
  if (/v\.douyin\.com|v\.iesdouyin\.com|b23\.tv|bili2233\.cn|bili22\.cn/.test(url)) return { kind: "short", id: "", url };
  if (/mp\.weixin\.qq\.com/.test(url)) return { kind: "weixin", id: "", url };
  if (/(pan\.baidu\.com|aliyundrive\.com|alipan\.com|pan\.quark\.cn|123pan\.com|pan\.xunlei\.com|cloud\.189\.cn)/.test(url)) {
    // 传 raw 不是 url：提取码常常只写在分享文案里（「提取码：abcd」），不在链接上
    const share = netdiskShare(raw);
    return { kind: "netdisk", id: "", url: share.url, pwd: share.pwd, name: share.name };
  }
  if (/^[A-Za-z]:[\\/]/.test(url)) return { kind: "file", id: "", url };
  if (/\.(mp4|webm|mkv|mov|m4v|mp3|m4a|flac|wav|ogg)(\?|$)/i.test(url)) return { kind: "direct", id: "", url };
  if (/^https?:\/\//i.test(url)) return { kind: "web", id: "", url };
  return { kind: "file", id: "", url };
}

function embedFor(link, startAt) {
  const t = Math.max(0, Math.floor(startAt || 0));
  const auto = t > 0 ? 1 : 0;
  if (link.kind === "bilibili") {
    return `https://player.bilibili.com/player.html?bvid=${link.id}&page=${link.page || 1}`
      + `&high_quality=1&danmaku=0&autoplay=${auto}`;
  }
  if (link.kind === "youtube") {
    return `https://www.youtube.com/embed/${link.id}?enablejsapi=1&rel=0`
      + `${t ? `&start=${t}&autoplay=1` : ""}`;
  }
  if (link.kind === "douyin") {
    return `https://open.douyin.com/player/video?vid=${link.id}&autoplay=${auto}`;
  }
  return null;
}

/** B站 内嵌播放器地址（隐藏弹幕、隐藏相关推荐、可按需隐藏自带控制条） */
/** 生成能在 Obsidian 内部跳转播放的时间戳链接（走插件注册的 obsidian://vns 协议） */
function tsLink(link, sec, mode) {
  const s = Math.max(0, Math.floor(sec || 0));
  if (mode === "browser") return seekUrl(link, s);
  const u = encodeURIComponent(link.url || "");
  const p = link.kind === "bilibili" && link.page > 1 ? `&p=${link.page}` : "";
  return `obsidian://vns?u=${u}&t=${s}${p}`;
}

function seekUrl(link, sec) {
  const s = Math.max(0, Math.floor(sec || 0));
  if (link.kind === "bilibili") {
    const base = (link.url || "").split("?")[0];
    return `${base}?t=${s}${link.page > 1 ? `&p=${link.page}` : ""}`;
  }
  if (link.kind === "youtube") return `https://youtu.be/${link.id}?t=${s}`;
  return link.url;
}

async function ensureFolder(app, path) {
  const p = normalizePath(path);
  if (!p) return;
  if (app.vault.getAbstractFileByPath(p)) return;
  try { await app.vault.createFolder(p); } catch (e) { /* exists */ }
}

function uniquePath(app, folder, base, ext = "md") {
  const dir = normalizePath(folder);
  let path = normalizePath(`${dir}/${base}.${ext}`);
  let n = 2;
  while (app.vault.getAbstractFileByPath(path)) {
    path = normalizePath(`${dir}/${base} (${n}).${ext}`);
    n += 1;
  }
  return path;
}

// ---------------------------------------------------------------------------
// 本机密钥加密（Electron safeStorage → Windows DPAPI / macOS 钥匙串 / libsecret）
// 参考 obsidian-copilot 的 src/encryptionService.ts（MIT）的「桌面前缀 + base64」做法，
// 但**不采用**它那套「硬编码密钥 + WebCrypto」的兜底层：那只是混淆，不是加密。
// 这里的原则：拿不到系统钥匙串就宁可不落盘，绝不把明文写进 data.json。
// ---------------------------------------------------------------------------
const SECRET_PREFIX = "vns_enc_v1:";
// 落盘前要加密的字段：API Key 与抖音 Cookie 都是凭据，明文写进 data.json 等于摊在磁盘上
const SECRET_FIELDS = ["llmApiKey", "douyinCookieHeader"];
// 只有 API Key 在「拿不到系统钥匙串」时宁可不落盘；Cookie 丢了登录态更烦，退化成明文
const SECRET_DROP_IF_UNSAFE = new Set(["llmApiKey"]);

function getSafeStorage() {
  try {
    if (typeof Platform === "object" && Platform && Platform.isDesktopApp === false) return null;
    const electron = require("electron");
    const ss = (electron && electron.safeStorage) ||
      (electron && electron.remote && electron.remote.safeStorage);
    if (!ss || typeof ss.encryptString !== "function" || typeof ss.decryptString !== "function") return null;
    if (typeof ss.isEncryptionAvailable === "function" && !ss.isEncryptionAvailable()) return null;
    return ss;
  } catch (e) {
    return null;
  }
}

function isEncryptedSecret(value) {
  return typeof value === "string" && value.startsWith(SECRET_PREFIX);
}

/** 明文 → 密文；拿不到系统钥匙串时返回 ""（调用方必须拒绝落盘） */
function encryptSecret(plain) {
  if (!plain) return "";
  const ss = getSafeStorage();
  if (!ss) return "";
  try {
    const buf = ss.encryptString(String(plain));
    return SECRET_PREFIX + Buffer.from(buf).toString("base64");
  } catch (e) {
    return "";
  }
}

/** 密文 → 明文；解不开返回 null（区别于空字符串） */
function decryptSecret(enc) {
  if (!isEncryptedSecret(enc)) return null;
  const ss = getSafeStorage();
  if (!ss) return null;
  try {
    return ss.decryptString(Buffer.from(enc.slice(SECRET_PREFIX.length), "base64"));
  } catch (e) {
    return null;
  }
}

const DEFAULT_SETTINGS = {
  inboxFolder: "Clippings",
  ytDlpPath: "yt-dlp",
  asrEnabled: true,
  biliNative: true,   // 0.9.25 起默认用原生播放器（与抖音同一个组件），失败自动回退内嵌
  biliNativeMigrated: false,
  pdfEmbedded: true,   // 内置 pdf.js 阅读器：直接在插件渲染进程里画，不走 webview
  pdfEmbeddedMigrated: false,
  debugMode: false,     // 开发诊断模式：才允许 vns:// 的 probe/selftest 等命令写临时文件
  playRate: 1,          // 上次用的播放倍速，跨视频记忆
  playProgress: {},     // 每个视频的上次位置 { key: { t, d, at } }，只留最近 300 条
  pdfPackUrl: "https://github.com/FlowerSea111222/obsidian-video-note-studio/releases/latest/download/pdfjs.pack",  // PDF 引擎包地址；留空则用插件目录里的 pdfjs.pack，再退回 npm 镜像
  fallbackModel: "",    // 主模型失败（限流/超时/额度）时自动换这个
  promptDeep: "",       // 视频笔记（深度笔记）的提示词模板；留空用内置模板
  promptDeepArticle: "", // 文章笔记（网页/公众号/网盘）的提示词模板；留空用内置模板
  promptMerged: false,   // 1.2.2 模板迁移（删行动清单、章节并入要点）是否已做过
  readerFontSize: 15,   // 文档阅读器正文字号（px）
  readerWidth: 760,     // 文档阅读器正文最大宽度（px）
  readerMode: "body",   // 网页/公众号阅读视图：body = 只显示正文（默认）；page = 显示原网页
  pdfColor: "auto",     // auto = 按文件做 ICC 色彩管理；noicc = 关闭 ICC（颜色更浓，适合「看起来发淡」的文件）
  autoOpenPlayerOnNote: true,
  biliNativeQn: 80,
  pythonPath: "python",
  asrModel: "small",
  modelDir: "",
  asrLanguage: "",
  asrDevice: "auto",
  asrGlossary: "",
  asrProofread: true,
  asrWorker: true,  // 常驻转录进程：模型只加载一次（占 2–3 GB 显存，空闲 10 分钟自动退出）
  localOcr: true,   // 字幕转写优先用本地 OCR（0 token）；装不上自动退回视觉模型
  asrProofreadAll: false,   // true = 所有段都送模型校对；默认只校对 Whisper 标记为「拿不准」的段，省 token
  asrProofreadModel: "",
  noteModel: "",
  cheapModel: "",     // 省钱模型：分段提炼这类简单活走它（留空 = 和深度笔记同一个模型）
  noteMode: "auto",   // 生成方式：auto 自动判断 / transcript 总是转录 / visual 总是读画面
  favSmartRoute: false, // 抖音收藏单条生成也走自动挑路（较慢，默认关）
  summaryCache: {},   // 摘要缓存 { key: { summary, at } }：同一视频重复生成笔记时直接复用
  deepNotes: true,
  noteBodyTranscript: false,
  favAsrMaxMin: 30,
  lastAsrError: "",
  subsLangs: "zh-Hans,zh-CN,zh,en",
  llmBaseUrl: "https://api.deepseek.com/v1",
  llmApiKey: "",
  llmModel: "deepseek-chat",
  visionModel: "",
  magpieEnabled: false,
  magpieBaseUrl: "http://127.0.0.1:3425/v1",
  magpieModel: "auto/deepseek-v4.1-flash",
  autoSummarize: true,
  autoTranslate: false,
  translateTo: "zh",
  autoCanvas: false,
  canvasFolder: "Canvas",
  ocrFolder: "Clippings/OCR",
  bookFolder: "Books",
  clipperCompat: true,
  clipperTags: "clippings",
  habitNote: "_meta/使用习惯.md",
  habitEnabled: true,
  habits: { counters: {}, events: [] },
  onboarded: undefined,   // 全新安装时弹一次欢迎页；老用户 loadSettings 里自动置真
  pdfSelHint: false,      // PDF 选中复制的一次性提示
  biliCookies: {},
  biliUser: null,
  webviewPages: true,
  netdiskNative: true,   // 网盘「在线播放」地址走插件自绘播放器（关掉则一律内嵌浏览器）
  visualMaxFrames: 60,   // 画面笔记最多抽多少关键帧（越多越全，越慢越贵）
  visualFrameWidth: 960,  // 画面笔记抽帧宽度：图片 token 跟分辨率走，1280 → 960 约省 40%
  visualNoteImages: 12,  // 画面笔记里最多插多少张页面截图
  visualSubtitleStep: 1.2,  // 字幕转写每多少秒抽一帧
  wvVolume: 1,
  douyinCookieHeader: "",
  douyinCookieAt: 0,
  favFolder: "",   // 抖音收藏笔记的父目录；空 = 库根目录，收藏夹分类名直接作为一级目录
  biliFavFolder: "",   // B站收藏笔记目录；空 = <favFolder>/B站收藏/<夹名>/
  favGuessFolder: true,   // 「全部收藏」里选中的视频，尽量反查它属于哪个收藏夹
  favAttachFolder: "抖音收藏/附件",
  favMode: "light",
  favLightTranscribe: true, // 轻模式也给抖音视频做本地转录（字幕轨没有，时间戳只能转录出来）
  favPrefetch: true,   // 打开收藏窗口后在后台预取最近用过的收藏夹第 1 页，下次点开秒出卡片
  favPrefetchMax: 6,   // 一次预取几个夹（1-12），只取每个夹的第 1 页
  favCoverCache: true,   // 收藏卡片封面下载到本地缓存目录，第二次打开秒出图
  favCacheDir: ".vns",   // 收藏缓存目录（库内相对路径）；封面存 <该目录>/covers/
  favLimit: 20,
  favPageDelayMin: 6,
  favPageDelayMax: 12,
  favAutoSync: false,
  favEveryMin: 0,
  favLastSync: 0,
};

/* ============================ 播放器视图 ============================ */

class VideoPlayerView extends ItemView {
  constructor(leaf, plugin) {
    super(leaf);
    this.plugin = plugin;
    this.link = null;
    this.notePath = null;
    this.videoEl = null;
    this.iframeEl = null;
    this.webviewEl = null;
    this.webviewWarnEl = null;
    this.lastKnownTime = 0;
    this.timer = null;
    this.onMessage = this.onMessage.bind(this);
  }

  getViewType() { return VIEW_TYPE_PLAYER; }
  getDisplayText() { return this.link ? (this.link.title || this.link.url) : "Video Note Studio"; }
  getIcon() { return "play-circle"; }

  async onOpen() {
    this.registerDomEvent(window, "message", this.onMessage);
    this.render();
    const pending = this.plugin.pendingUrl;
    if (pending) { this.plugin.pendingUrl = null; await this.load(pending); }
  }

  async onClose() {
    this.destroyPlayerChrome();
    this.destroyWebviewControls();
    this.hideQualityMenu();
    if (this.webviewEl) { try { this.webviewEl.remove(); } catch (e) { /* ignore */ } this.webviewEl = null; }
  }

  onMessage(ev) {
    try {
      const data = typeof ev.data === "string" ? JSON.parse(ev.data) : ev.data;
      if (data && data.info && typeof data.info.currentTime === "number") {
        this.lastKnownTime = data.info.currentTime;
        this.updateClock();
      }
    } catch (e) { /* 非 JSON 消息忽略 */ }
  }

  render() {
    const root = this.contentEl;
    root.empty();
    root.addClass("vns-root");

    const toolbar = root.createDiv({ cls: "vns-toolbar" });
    const btn = (parent, label, fn, cls, icon) => {
      const b = vnsButton(parent, label, cls, icon);
      b.addEventListener("click", fn);
      return b;
    };

    // 来源：只放与输入有关的控件
    const inputRow = toolbar.createDiv({ cls: "vns-input-row" });
    this.urlInput = inputRow.createEl("input", {
      cls: "vns-url", type: "text",
      placeholder: "粘贴视频 / 网页链接，或选择本地文件…",
    });
    this.urlInput.addEventListener("keydown", (e) => { if (e.key === "Enter") this.load(this.urlInput.value); });
    const sourceBtns = inputRow.createDiv({ cls: "vns-btn-group" });
    btn(sourceBtns, "播放", () => this.load(this.urlInput.value), "is-accent", "play");
    btn(sourceBtns, "本地", () => this.plugin.pickLocalVideo((sel) => this.loadLocalPicked(sel)), "", "folder-open");
    // 清除：纯图标按钮，用原生 .clickable-icon（透明底 + 悬停高亮）
    const clearBtn = sourceBtns.createEl("button", { cls: "clickable-icon" });
    clearBtn.setAttribute("aria-label", "清除");
    clearBtn.title = "清除当前视频";
    setCtlIcon(clearBtn, "x");
    clearBtn.addEventListener("click", () => this.clearAll());

    // 播放器（紧贴输入区下方，尽量上移）——视频标题等信息改为贴在播放器下方，不再单独占一行
    this.stageWrap = root.createDiv({ cls: "vns-stage-wrap" });
    this.stage = this.stageWrap.createDiv({ cls: "vns-stage" });
    this.showEmpty("粘贴链接或选择本地视频开始");

    // ─── 播放器下方：操作按钮行 ───
    this.actionBar = root.createDiv({ cls: "vns-actionbar" });
    const actionBtn = (label, fn, cls, icon) => {
      const b = vnsButton(this.actionBar, label, cls, icon);
      b.addEventListener("click", fn);
      return b;
    };
    actionBtn("打时间戳", () => this.captureTimestamp(), "is-accent", "timer");
    // 生成笔记：转录 / 画面 / 字幕三种来源合成一个按钮，默认走「转录 + AI 笔记」；
    // 另外两种在命令面板（画面笔记 / 字幕转写），没有音轨时这里也会提示
    this.noteBtn = actionBtn("生成笔记", () => this.runGenerateNote(), "", "file-plus");
    actionBtn("生成 Canvas", () => this.generateCanvas(), "", "layout-grid");
    // 生成的按钮统一靠左：右侧留给属性/状态（垫一个把剩下的空间吃掉）
    this.actionBar.createDiv({ cls: "vns-actionbar-spacer" });

    // B站登录按钮仅在未登录时提示；已登录不显示。
    // 放在操作条最右侧（原来绝对定位浮在概要面板右下角，会压住内容）
    this.biliLoginBtn = vnsButton(this.actionBar, "B站登录", "", "log-in");
    this.biliLoginBtn.title = "扫码登录后，播放器使用你的账号清晰度（具体画质取决于视频与账号权限）";
    this.biliLoginBtn.addEventListener("click", () => this.openBiliLogin());
    this._syncBiliLoginBtn();

    // ─── 播放器下方空白区：显示当前视频笔记的「概要 / 要点」 ───
    this.summaryPanel = root.createDiv({ cls: "vns-summary" });
    this.summaryPanel.createDiv({ cls: "vns-summary-empty", text: "概要会显示在这里（生成笔记后自动载入）" });

    // 状态行：工具类操作（提取、加载、生成）的结果在这里说清楚，
    // 需要人注意的再另发 Notice。只在有内容时占高度。
    this.statusEl = root.createDiv({ cls: "vns-player-status is-empty", attr: { role: "status", "aria-busy": "false" } });
    // 底部时间状态栏已移除（用户不需要时间显示）
  }

  /** 舞台空状态（图标由 .vns-empty::before 画，这里只统一入口） */
  showEmpty(text) {
    if (!this.stage) return;
    this.stage.empty();
    this.stage.createDiv({ cls: "vns-empty", text });
  }

  /** 读取笔记并解析出「概要 / 要点」两段 */
  async loadSummaryPanel() {
    if (!this.summaryPanel) return;
    this.summaryPanel.empty();
    if (!this.link) {
      this.summaryPanel.createDiv({ cls: "vns-summary-empty", text: "播放视频后，这里显示概要和时间戳" });
      return;
    }
    let data = await this.plugin.loadPanelData(this.link);
    let noteFile = null;
    const path = this.notePath || this.plugin.lookupNote(this.link.url);
    if (path) {
      const f = this.app.vault.getAbstractFileByPath(normalizePath(path));
      if (f instanceof TFile) noteFile = f;
    }
    // 兼容旧笔记：面板数据不存在时，从笔记里解析
    if (!data && noteFile) {
      const md = await this.app.vault.read(noteFile);
      const pick = (name) => {
        const re = new RegExp(`##\\s*${name}\\s*\\n([\\s\\S]*?)(?=\\n##\\s|$)`);
        const m = md.match(re);
        return m ? m[1].trim() : "";
      };
      const overview = pick("概要");
      const rows = (text) => {
        const out = [];
        for (const line of String(text || "").split(/\r?\n/)) {
          const m = line.match(/^\s*>?\s*[-*+]\s*\[?(\d{1,2}(?::\d{2}){1,2})\]?\s*(.*)$/);
          if (!m) continue;
          const p = m[1].split(":").map((x) => parseInt(x, 10));
          if (p.some((x) => !Number.isFinite(x))) continue;
          const sec = p.length === 3 ? p[0] * 3600 + p[1] * 60 + p[2] : p[0] * 60 + p[1];
          const txt = m[2].replace(/^\([^)]*\)\s*/, "").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/\*\*/g, "").trim();
          if (txt) out.push([sec, txt]);
        }
        return out;
      };
      let transcript = rows(pick("时间戳"));
      // 抖音收藏笔记：逐字稿写在 callout 里；没有逐字稿时用要点里的时间戳
      if (!transcript.length) transcript = rows(md.split(/\r?\n/).filter((l) => /^\s*>/.test(l)).join("\n"));
      if (!transcript.length) transcript = rows(pick("要点"));
      // 只有旧笔记才有「## 章节」；新笔记的层级信息在「## 要点」里，而 要点 上面已经当时间戳读了，
      // 再拿来当章节就会在面板里出现两遍同样的行
      const outline = rows(pick("章节"));
      if (overview || transcript.length || outline.length) data = { overview, outline, transcript };
    }
    // 旧面板数据里没有章节大纲：从笔记正文的「## 章节」补一份
    // （新格式正文里的章节已去掉时间戳，解析结果为空，不影响显示）
    if (data && !(data.outline || []).length && noteFile) {
      try {
        const md2 = await this.app.vault.read(noteFile);
        const sec = md2.match(/##\s*章节\s*\n([\s\S]*?)(?=\n##\s|$)/);
        const rows2 = sec ? this.plugin.parseFavPoints(sec[1]) : [];
        if (rows2.length) data.outline = rows2;
      } catch (e) {
        console.debug("[vns] 章节回填失败", e && e.message);
      }
    }
    if (!data || (!data.overview && !(data.outline || []).length && !(data.transcript || []).length)) {
      this.summaryPanel.createDiv({
        cls: "vns-summary-empty",
        text: noteFile
          ? "这篇笔记还没有概要和时间戳。要补上：重新点「生成笔记」（配好模型 API 才有概要，视频需要字幕或本地转录）"
          : "还没有这篇视频的笔记。点上方「生成笔记」，完成后这里会出现概要和时间戳",
      });
      return;
    }

    if (data.overview) {
      const head = this.summaryPanel.createDiv({ cls: "vns-summary-head" });
      head.createSpan({ cls: "vns-summary-title", text: "概要" });
      if (noteFile) {
        const linkEl = head.createEl("button", { cls: "vns-summary-open", text: "打开笔记", attr: { type: "button" } });
        linkEl.addEventListener("click", () => this.app.workspace.getLeaf("tab").openFile(noteFile));
      }
      // 这篇是怎么生成出来的：平台字幕 / 本地转录 / 复用缓存 / 画面识别 / 字幕识别
      if (data.source) head.createSpan({ cls: "vns-summary-src", text: `来自${data.source}` });
      this.summaryPanel.createDiv({ cls: "vns-summary-body" }).createEl("p", { text: data.overview });
    }

    const drawRows = (titleText, rowsIn, kind) => {
      const rows2 = rowsIn || [];
      if (!rows2.length) return;
      this.summaryPanel.createDiv({ cls: "vns-summary-title vns-summary-title-gap", text: titleText });
      const list = this.summaryPanel.createDiv({ cls: "vns-ts-list" });
      if (kind) list.dataset.vnsKind = kind;
      for (const [t, text2] of rows2) {
        const row = list.createDiv({ cls: "vns-ts-row" });
        row.dataset.vnsStart = String(t);   // 供播放时跟随高亮
        const stamp = row.createEl("button", { cls: "vns-ts-time", text: fmtTime(t), attr: { type: "button" } });
        stamp.setAttribute("aria-label", `跳到 ${fmtTime(t)} ${String(text2).slice(0, 40)}`);
        row.setAttribute("role", "button");
        row.tabIndex = 0;
        row.addEventListener("keydown", (ev) => {
          if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); stamp.click(); }
        });
        stamp.addEventListener("click", (ev) => {
          ev.preventDefault();
          this.seek(t);
          if (this.videoEl) this.videoEl.play().catch(() => {});
        });
        row.createSpan({ cls: "vns-ts-text", text: String(text2) });
      }
    };
    // 带时间戳的内容统一放播放器下方：章节大纲 + 逐字稿，正文不再重复
    this._tsRows = [];
    if (this.summaryPanel) this.summaryPanel.querySelectorAll(".vns-ts-list").forEach((n) => n.remove());
    this._tsHighlighted = null;   // 旧行已被移除，别持有游离节点
    drawRows("章节", data.outline, "outline");
    drawRows("时间戳", data.transcript, "transcript");
  }

  /** 播放到哪一句就把那一行点亮（逐字稿跟随），只在换行时动 DOM */
  followTranscript(sec) {
    if (!this.summaryPanel) return;
    const lists = this.summaryPanel.querySelectorAll('.vns-ts-list[data-vns-kind="transcript"]');
    if (!lists.length) return;
    for (const list of lists) {
      const rows = list.querySelectorAll(".vns-ts-row[data-vns-start]");
      if (!rows.length) continue;
      let idx = -1;
      for (let i = 0; i < rows.length; i += 1) {
        const start = Number(rows[i].dataset.vnsStart);
        if (!isFinite(start)) continue;
        if (start <= sec) idx = i; else break;
      }
      if (idx < 0) return;
      if (this._tsHighlighted === rows[idx]) return;
      if (this._tsHighlighted) this._tsHighlighted.removeClass("is-current");
      rows[idx].addClass("is-current");
      this._tsHighlighted = rows[idx];
      // 只有滚出可视区才滚，避免用户手动翻看时被抢走
      // .vns-ts-list 没有 overflow，真正的滚动容器是 .vns-summary
      const box = this.summaryPanel;
      const top = rows[idx].offsetTop;
      const h = rows[idx].offsetHeight;
      if (top < box.scrollTop || top + h > box.scrollTop + box.clientHeight) {
        box.scrollTop = Math.max(0, top - box.clientHeight / 2 + h / 2);
      }
      return;
    }
  }

  /** 同步 B站登录按钮显隐：已登录时完全隐藏，不打扰 */
  _syncBiliLoginBtn() {
    if (!this.biliLoginBtn) return;
    const logged = !!(this.plugin.settings.biliCookies && Object.keys(this.plugin.settings.biliCookies).length);
    this.biliLoginBtn.style.display = logged ? "none" : "";
  }

  /** 视频信息行已移除（用户要求直接删掉，不做展示），保留空方法兼容调用点 */
  updateMeta(link) {
    this._syncBiliLoginBtn();
  }

  openBiliLogin() {
    new BiliLoginModal(this.app, this.plugin, async (loggedIn) => {
      this._syncBiliLoginBtn();
      if (loggedIn && this.link && this.link.kind === "bilibili") this.attach(this.link, this.currentTime());
    }).open();
  }

  /** 播放器内的状态行：只在有话要说时占一行高度，有内容时对读屏播报。
   *  媒体类状态（缓冲、加载中）走 aria-live=off，避免读屏反复打断。 */
  setStatus(text) {
    console.debug("[vns]", text);
    if (!this.statusEl) {
      if (!this.contentEl) return;
      this.statusEl = this.contentEl.createDiv({
        cls: "vns-player-status",
        attr: { role: "status" },
      });
    }
    const msg = String(text || "").trim();
    this.statusEl.setText(msg);
    this.statusEl.toggleClass("is-empty", !msg);
    this.statusEl.setAttribute("aria-busy", msg ? "true" : "false");
  }

  clearAll() {
    this.destroyPlayerChrome();
    this.hideQualityMenu();
    // 停掉正在播放的视频 / iframe
    if (this.videoEl) {
      try { this.videoEl.pause(); this.videoEl.removeAttribute("src"); this.videoEl.load(); } catch (e) { /* ignore */ }
      this.videoEl = null;
    }
    if (this.audioEl) {
      try { this.audioEl.pause(); this.audioEl.removeAttribute("src"); this.audioEl.load(); } catch (e) { /* ignore */ }
      this.audioEl = null;
    }
    if (this.iframeEl) { this.iframeEl.src = "about:blank"; this.iframeEl = null; }
    if (this.webviewEl) { try { this.webviewEl.remove(); } catch (e) { /* ignore */ } this.webviewEl = null; }
    this.destroyWebviewControls();
    if (this.stage) this.stage.removeClass("is-webview");
    this.webviewWarnEl = null;

    // 重置状态
    this.link = null;
    this.notePath = null;
    this.lastKnownTime = 0;

    // 清空 UI
    if (this.urlInput) this.urlInput.value = "";
    if (this.stage) this.showEmpty("粘贴链接或选择本地视频开始");
    this.updateMeta(null);
    this.updateClock();
    this.setStatus("已清除");
  }

  async load(input, startAt, opts) {
    const raw = String(input || "").trim();
    if (!raw) return;
    this._forceReader = !!(opts && opts.reader);
    this.plugin.recordHabit("player-load");
    let link = detectLink(raw);
    // 抖音链接会被 detectLink 规范化成 https://www.douyin.com/video/<id>，这里不要用原始分享链接覆盖它
    // 网盘链接同上：detectLink 已经把提取码拼进 ?pwd=，覆盖回原链接会丢提取码
    if (link.kind !== "douyin" && link.kind !== "netdisk") link.url = link.kind === "file" ? raw : extractUrl(raw);
    if (link.kind === "file") {
      const f = this.app.vault.getAbstractFileByPath(normalizePath(raw));
      if (f instanceof TFile) return this.loadFile(f, startAt);
      // 不在库里：按磁盘绝对路径打开（file:// 与 app://local/ 会被 Obsidian 拦，统一走本机媒体服务）
      if (/^[A-Za-z]:[\\/]/.test(raw) || /^file:\/\//i.test(raw)) return this.loadLocalPath(raw, startAt);
      new Notice("找不到这个本地文件：可以点「本地」从磁盘选，或把完整路径粘到地址栏");
      return;
    }
    if (link.kind === "short") {
      this.setStatus("解析分享短链…");
      try {
        // 注意传抠出来的短链（link.url），不能传 raw：raw 可能是整段分享文案
        link = await this.plugin.resolveShortLink(link.url);
      } catch (e) {
        new Notice(e.message, 8000);
        this.showEmpty(e.message);
        return;
      }
    }
    await this.fillMeta(link);
    this.attach(link, startAt);
  }

  /** 本地 Markdown / 纯文本：在播放器里按阅读模式渲染 */
  async showLocalDoc(rawPath) {
    const fsMod = nodeFs;
    const abs = String(rawPath || "").trim().replace(/^file:\/\/\/?/i, "");
    let text = "";
    try {
      text = fsMod.readFileSync(abs, "utf8");
    } catch (e) {
      // 库里文件传进来的可能是 app:// 资源地址，改走 vault 读取
      try {
        const p = decodeURI(String(abs).replace(/^app:\/\/local\//i, ""));
        const t = this.app.vault.getAbstractFileByPath(normalizePath(p));
        if (t instanceof TFile) text = await this.app.vault.read(t);
      } catch (e2) { /* ignore */ }
    }
    if (!text) { new Notice(`读不到这个文件：${abs}`, 8000); return; }
    const title = abs.split(/[\\/]/).pop().replace(/^app:\/\/local\//i, "");
    const ext = String(title).split(".").pop().toLowerCase();
    this.link = { kind: "file", id: abs, url: abs, title };
    this.contentEl.addClass("vns-reader");
    this.contentEl.addClass("vns-reader-doc");
    this.contentEl.style.setProperty("--vns-reader-font", (Number(this.plugin.settings.readerFontSize) || 15) + "px");
    this.contentEl.style.setProperty("--vns-reader-width", (Number(this.plugin.settings.readerWidth) || 760) + "px");
    this.urlInput.value = abs;
    this.stage.empty();
    const wrap = this.stage.createDiv({ cls: "vns-doc" });
    const body = wrap.createDiv({ cls: "vns-doc-body" });
    if (text.length > 400000) text = text.slice(0, 400000) + "\n\n…（文件较大，只显示前 40 万字符）";
    if (ext === "md" || ext === "markdown") {
      try { await MarkdownRenderer.render(this.app, text, body, abs, this); }
      catch (e) { body.setText(text); }
    } else {
      body.addClass("is-plain");
      body.setText(text);
    }
    this.loadSummaryPanel().catch(() => {});
    this.setStatus("本地文档：" + title);
  }

  /** 本地 PDF：默认在插件自己的渲染进程里用 pdf.js 直接画（不走 webview） */
  async showLocalPdf(absPath) {
    const abs = String(absPath || "").trim().replace(/^file:\/\/\/?/i, "");
    const title = abs.split(/[\\/]/).pop() || "PDF";
    this.link = { kind: "file", id: abs, url: abs, title };
    this.contentEl.addClass("vns-reader");
    this.contentEl.addClass("vns-reader-doc");
    this.urlInput.value = abs;
    this.stage.empty();

    if (this.plugin.settings.pdfEmbedded === false) {
      // 关掉内置阅读器：复制到库内，交给 Obsidian 自己的 PDF 阅读器
      const hint = this.stage.createDiv({ cls: "vns-doc" });
      const body = hint.createDiv({ cls: "vns-doc-body" });
      body.createEl("h3", { text: title });
      body.createEl("p", { text: "已复制到「本地文件」并用 Obsidian 自带的 PDF 阅读器打开（在主窗口标签页里，可批注/搜索）。" });
      this.importPdfToVault(abs, title);
      return;
    }

    const wrap = this.stage.createDiv({ cls: "vns-pdf-doc" });
    // 第一次打开 PDF：说清楚「现在可以选中复制了」，不然用户不会去找
    if (!this.plugin.settings.pdfSelHint) {
      this.plugin.settings.pdfSelHint = true;
      this.plugin.saveSettings().catch(() => {});
      new Notice("PDF 可以直接拖选文字：选中后按 Ctrl+C，或点选区旁浮出的「复制」", 9000);
    }
    const bar = wrap.createDiv({ cls: "vns-pdf-bar" });    const mkBtn = (label, fn, tip, extraCls) => {
      const b = bar.createEl("button", { cls: `vns-pdf-btn ${extraCls || ""}`.trim(), text: label });
      if (tip) b.title = tip;
      b.onclick = (ev) => { ev.preventDefault(); fn(); };
      return b;
    };
    const prevBtn = mkBtn("‹", () => { if (state.doc) { state.page = clampPage(state.page - 1); draw(); } }, "上一页");
    const pageNoEl = bar.createEl("input", { cls: "vns-pdf-page-no", attr: { type: "number", min: "1", value: "1" } });
    const countEl = bar.createEl("span", { cls: "vns-pdf-count", text: "/ 1" });
    const nextBtn = mkBtn("›", () => { if (state.doc) { state.page = clampPage(state.page + 1); draw(); } }, "下一页");
    mkBtn("−", () => zoomBy(1 / 1.2), "缩小");
    const zoomEl = bar.createEl("span", { cls: "vns-pdf-zoom", text: "100%" });
    mkBtn("+", () => zoomBy(1.2), "放大");
    mkBtn("适宽", () => { state.fit = "width"; draw(); }, "适合宽度");
    mkBtn("整页", () => { state.fit = "page"; draw(); }, "整页显示");
    const copyBtn = mkBtn("复制本页", () => copyPage(), "把本页文字复制到剪贴板", "is-copy");
    const selCopyBtn = mkBtn("复制所选", () => copySelection(), "复制当前选中的文字（选中后也可以直接按 Ctrl+C）", "is-copy");
    const ocrBtn = mkBtn("OCR 本页", () => ocrPage(), "扫描件没有文字层时，用视觉模型把这一页识别成文字并复制", "is-copy");
    const copyAllBtn = mkBtn("复制全文", () => copyAll(), "把整份 PDF 的文字复制到剪贴板", "is-copy");
    const searchBtn = mkBtn("搜索", () => runSearch(), "在当前 PDF 里全文搜索（扫描件需要先 OCR）");
    const outlineBtn = mkBtn("目录", () => showOutline(), "显示 PDF 自带的目录大纲");
    bar.createEl("span", { cls: "vns-pdf-title", text: title });
    const scroll = wrap.createDiv({ cls: "vns-pdf-scroll" });
    const pageEl = scroll.createDiv({ cls: "vns-pdf-page" });
    // 搜索/目录结果都落在这个可折叠面板里
    const sideEl = wrap.createDiv({ cls: "vns-pdf-side" });
    sideEl.style.display = "none";

    const state = { doc: null, page: 1, zoom: 1, fit: "width", busy: false, pdfjs: null, base: "", renderTask: null, drawToken: 0 };
    // 挂到视图上：销毁/切换内容时要能取消还在跑的渲染任务
    this._pdfState = state;
    const clampPage = (n) => Math.min(Math.max(1, n), state.doc ? state.doc.numPages : 1);
    const zoomBy = (f) => { state.zoom = Math.min(4, Math.max(0.3, state.zoom * f)); draw(); };

    const pageText = async (p) => {
      const page = await state.doc.getPage(p);
      const tc = await page.getTextContent();
      let out = "";
      for (const it of tc.items || []) {
        out += it.str || "";
        if (it.hasEOL) out += "\n";
      }
      return out;
    };
    const jumpToPage = (p) => { if (state.doc) { state.page = clampPage(p); draw(); } };

    /** 侧栏面板（搜索 / 目录共用） */
    const sideHead = (titleText, onClose) => {
      sideEl.empty();
      sideEl.style.display = "block";
      const head = sideEl.createDiv({ cls: "vns-pdf-side-head" });
      head.createSpan({ text: titleText });
      const close = head.createEl("button", { cls: "vns-pdf-btn", text: "关闭" });
      close.onclick = onClose;
      return sideEl;
    };

    /** 目录大纲：pdf.js 的 getOutline() 直接给树 */
    const showOutline = async () => {
      if (!state.doc) return;
      let outline = null;
      try { outline = await state.doc.getOutline(); } catch (e) { outline = null; }
      const panel = sideHead("目录", () => { sideEl.style.display = "none"; });
      if (!outline || !outline.length) {
        panel.createDiv({ cls: "vns-pdf-side-empty", text: "这份 PDF 没有目录大纲" });
        return;
      }
      const render = (items, depth) => {
        for (const it of items) {
          const row = panel.createEl("button", { cls: "vns-pdf-side-row", text: it.title || "(未命名)", attr: { type: "button" } });
          row.style.paddingLeft = `${8 + depth * 12}px`;
          row.onclick = async () => {
            try {
              const dest = typeof it.dest === "string" ? await state.doc.getDestination(it.dest) : it.dest;
              if (!dest || !dest[0]) return;
              const idx = await state.doc.getPageIndex(dest[0]);
              jumpToPage(idx + 1);
            } catch (e) {
              new Notice("这个目录项指向的位置无法解析（PDF 内部链接损坏），请直接翻到对应页", 5000);
              console.debug("[vns] outline dest", e && e.message);
            }
          };
          if (it.items && it.items.length) render(it.items, depth + 1);
        }
      };
      render(outline, 0);
    };

    /** 全文搜索：逐页取文字层匹配，结果点一下就跳页 */
    const runSearch = async () => {
      if (!state.doc) return;
      new UrlModal(this.app, (kw) => { if (kw) doSearch(kw); }, "", "在 PDF 里搜索", "搜索").open();
    };

    const doSearch = async (kw) => {
      // 取消令牌：连搜两次时，旧扫描完成后不得覆盖新结果
      const searchToken = (this._pdfSearchToken = (this._pdfSearchToken || 0) + 1);
      const panel = sideHead(`搜索「${kw}」`, () => { sideEl.style.display = "none"; });
      panel.createDiv({ cls: "vns-pdf-side-empty", text: "正在扫描…" });
      const hits = [];
      const needle = kw.toLowerCase();
      try {
        // pageText 纯读文本、无副作用，各页彼此独立：并发 4 页取文本，
        // 300 页 PDF 从 300 次串行往返降到约 75 轮
        const pages = [];
        for (let p = 1; p <= state.doc.numPages; p += 1) pages.push(p);
        const texts = await mapLimit(pages, 4, (p) => pageText(p));
        for (let i = 0; i < pages.length; i += 1) {
          const raw = texts[i];          // 只取一遍：原文做预览，小写副本做匹配
          const text = raw.toLowerCase();
          if (text.indexOf(needle) < 0) continue;
          // 摘出命中附近的一小段当预览
          const at = text.indexOf(needle);
          const from = Math.max(0, at - 30);
          hits.push({ p: pages[i], preview: raw.slice(from, from + 90).replace(/\s+/g, " ") });
        }
      } catch (e) {
        if (searchToken !== this._pdfSearchToken) return;   // 已被新搜索顶替
        panel.empty();
        const head = sideHead(`搜索「${kw}」`, () => { sideEl.style.display = "none"; });
        head.createDiv({ cls: "vns-pdf-side-empty", text: "搜索出错：" + ((e && e.message) || e) });
        return;
      }
      if (searchToken !== this._pdfSearchToken) return;   // 已被新搜索顶替
      const head = sideHead(`搜索「${kw}」（${hits.length} 页）`, () => { sideEl.style.display = "none"; });
      if (!hits.length) {
        head.createDiv({ cls: "vns-pdf-side-empty", text: "没有匹配。扫描件需要先「OCR 本页」才有文字层。" });
        return;
      }
      for (const h of hits) {
        const row = head.createEl("button", { cls: "vns-pdf-side-row", attr: { type: "button" } });
        row.createSpan({ cls: "vns-pdf-side-page", text: `P${h.p}` });
        row.createSpan({ text: h.preview || "" });
        row.onclick = () => jumpToPage(h.p);
      }
    };

    const doCopy = async (text, what) => {      try {
        if (navigator.clipboard && navigator.clipboard.writeText) await navigator.clipboard.writeText(text);
        else throw new Error("no clipboard api");
        new Notice(`已复制${what}（${text.length} 字）`, 4000);
      } catch (e) {
        // 兜底：临时 textarea + execCommand
        try {
          const ta = document.createElement("textarea");
          ta.value = text;
          ta.style.cssText = "position:fixed;left:-9999px";
          document.body.appendChild(ta);
          ta.select();
          const ok = document.execCommand("copy");
          ta.remove();
          if (!ok) throw new Error("execCommand 失败");
          new Notice(`已复制${what}（${text.length} 字）`, 4000);
        } catch (e2) {
          new Notice("复制失败：" + ((e2 && e2.message) || e2), 8000);
        }
      }
    };
    const copyPage = async () => {
      if (!state.doc) return;
      try {
        copyBtn.disabled = true;
        const text = (await pageText(state.page)).trim();
        if (!text) { new Notice("这一页没有可复制的文字（可能是扫描图片）", 6000); return; }
        await doCopy(text, `第 ${state.page} 页文字`);
      } finally { copyBtn.disabled = false; }
    };
    const copyAll = async () => {
      if (!state.doc) return;
      if (copyAllBtn.disabled) return;
      copyAllBtn.disabled = true;
      copyAllBtn.setText("抽取中…");
      try {
        // 与搜索同理：并发 4 页取文本，mapLimit 保证按页码顺序拼接
        const pages = [];
        for (let p = 1; p <= state.doc.numPages; p += 1) pages.push(p);
        const texts = await mapLimit(pages, 4, (p) => pageText(p));
        let text = "";
        for (const t of texts) text += t + "\n\n";
        text = text.trim();
        if (!text) { new Notice("这份 PDF 没有可复制的文字（可能是扫描图片）", 6000); return; }
        await doCopy(text, `全文（${state.doc.numPages} 页）`);
      } finally {
        copyAllBtn.disabled = false;
        copyAllBtn.setText("复制全文");
      }
    };
    /** 扫描件兜底：把当前页画布交给 OCR，结果直接进剪贴板（本地 OCR 优先，0 token） */
    const ocrPage = async () => {
      try {
        ocrBtn.disabled = true;
        ocrBtn.setText("识别中…");
        const canvas = pageEl.querySelector("canvas");
        if (!canvas) throw new Error("这一页还没渲染好");
        const dataUrl = canvas.toDataURL("image/png");
        const b64 = String(dataUrl).split(",")[1] || "";
        let text = await this.plugin.ocrDataUrlLocal(b64);
        if (!text) {
          if (!this.plugin.settings.visionModel) {
            new Notice("这一页本地 OCR 没读出文字，可以先在设置里装本地字幕 OCR，或用视觉模型", 9000);
            return;
          }
          const md = await chat(this.plugin.settings, [{
            role: "user",
            content: [
              { type: "text", text: "把这张 PDF 页面里的文字完整提取出来，保留标题层级与段落顺序；如果有表格用 Markdown 表格。只输出内容，不要解释。" },
              { type: "image_url", image_url: { url: `data:image/png;base64,${b64}` } },
            ],
          }], { model: this.plugin.settings.visionModel, maxTokens: 4000, tag: "PDF OCR" });
          text = String(md || "").trim();
        }
        if (!text) throw new Error("没有读出文字");
        await doCopy(text, `第 ${state.page} 页 OCR 文字`);
      } catch (e) {
        new Notice("OCR 失败：" + ((e && e.message) || e), 10000);
      } finally {
        ocrBtn.disabled = false;
        ocrBtn.setText("OCR 本页");
      }
    };

    /* ---- 选中即复制：拖选文字后在选区旁浮出「复制 / 复制整页」气泡 ---- */
    // 播放器可能在独立窗口（popout）里，那个窗口有自己的 document/window
    const selDoc = (this.contentEl && this.contentEl.ownerDocument) || document;
    const selWin = selDoc.defaultView || window;
    const selBar = selDoc.createElement("div");
    selBar.className = "vns-pdf-selbar";
    selBar.style.display = "none";
    const selInfo = selDoc.createElement("span");
    selInfo.className = "vns-pdf-selinfo";
    selBar.appendChild(selInfo);
    const mkSelBtn = (label, title, fn) => {
      const b = selDoc.createElement("button");
      b.textContent = label;
      b.title = title;
      b.onmousedown = (ev) => { ev.preventDefault(); ev.stopPropagation(); };
      b.onclick = (ev) => { ev.preventDefault(); ev.stopPropagation(); fn(); };
      selBar.appendChild(b);
      return b;
    };
    mkSelBtn("复制", "复制选中的文字（也可直接按 Ctrl+C）", () => copySelection());
    mkSelBtn("复制整页", "复制本页全部文字", () => copyPage());
    selDoc.body.appendChild(selBar);
    const hideSelBar = () => { selBar.style.display = "none"; };
    const selectionInPage = () => {
      const sel = selWin.getSelection();
      if (!sel || sel.isCollapsed || !sel.rangeCount) return null;
      const text = String(sel.toString() || "");
      if (!text.trim()) return null;
      const anchor = sel.anchorNode;
      const el = anchor && (anchor.nodeType === 3 ? anchor.parentElement : anchor);
      if (!el || !el.closest || !el.closest(".vns-pdf-page")) return null;
      return { sel, text };
    };
    const showSelBar = () => {
      const hit = selectionInPage();
      if (!hit) { hideSelBar(); return; }
      let r = null;
      try { r = hit.sel.getRangeAt(0).getBoundingClientRect(); } catch (e) { r = null; }
      if (!r || (!r.width && !r.height)) { hideSelBar(); return; }
      selInfo.textContent = `${hit.text.replace(/\s+/g, " ").trim().length} 字`;
      selBar.style.display = "flex";
      const bw = selBar.offsetWidth || 168;
      const bh = selBar.offsetHeight || 30;
      const vw = selWin.innerWidth || 1200;
      const vh = selWin.innerHeight || 800;
      const left = Math.min(Math.max(8, r.left + r.width / 2 - bw / 2), Math.max(8, vw - bw - 8));
      // 0.9.42：优先放在选区「下方」。Obsidian 1.15 自带的选择工具栏永远贴在选区上方，
      // 以前气泡也在上方 → 被完全盖住，看起来就像「选中了没有任何复制入口」。
      const below = r.bottom + 8;
      const above = r.top - bh - 8;
      const top = below + bh <= vh - 8 ? below : (above >= 8 ? above : Math.min(vh - bh - 8, below));
      selBar.style.left = Math.round(left) + "px";
      selBar.style.top = Math.round(Math.max(8, top)) + "px";
    };
    const copySelection = async () => {
      const hit = selectionInPage();
      if (!hit) { new Notice("先在 PDF 上拖选一段文字，再复制", 4000); return; }
      await doCopy(hit.text, "所选文字");
      hideSelBar();
    };
    let selTimer = 0;
    const onSelChange = () => {
      clearTimeout(selTimer);
      selTimer = setTimeout(() => { try { showSelBar(); } catch (e) { /* ignore */ } }, 120);
    };
    const onPageMouseUp = () => { setTimeout(() => { try { showSelBar(); } catch (e) { /* ignore */ } }, 10); };
    const onDocMouseDown = (ev) => { if (!selBar.contains(ev.target)) hideSelBar(); };
    const onKeyDown = (ev) => {
      if (ev.key === "Escape") { hideSelBar(); return; }
      const mod = ev.ctrlKey || ev.metaKey;
      if (!mod || String(ev.key || "").toLowerCase() !== "c") return;
      // 选中了 PDF 文字就自己接管 Ctrl+C（Electron 的原生复制偶尔会被 Obsidian 的
      // 编辑器命令抢走，导致「选中了却复制不出来」）
      const hit = selectionInPage();
      if (!hit) return;
      ev.preventDefault();
      ev.stopPropagation();
      copySelection();
    };
    const onScrollHide = () => hideSelBar();
    pageEl.addEventListener("mouseup", onPageMouseUp);
    scroll.addEventListener("scroll", onScrollHide);
    selDoc.addEventListener("mouseup", onPageMouseUp);
    selDoc.addEventListener("mousedown", onDocMouseDown, true);
    selDoc.addEventListener("selectionchange", onSelChange);
    selDoc.addEventListener("keydown", onKeyDown, true);
    if (this._pdfSelCleanup) { try { this._pdfSelCleanup(); } catch (e) { /* ignore */ } }
    this._pdfSelCleanup = () => {
      hideSelBar();
      try { selBar.remove(); } catch (e) { /* ignore */ }
      try { pageEl.removeEventListener("mouseup", onPageMouseUp); } catch (e) { /* ignore */ }
      try { scroll.removeEventListener("scroll", onScrollHide); } catch (e) { /* ignore */ }
      try { selDoc.removeEventListener("mouseup", onPageMouseUp); } catch (e) { /* ignore */ }
      try { selDoc.removeEventListener("mousedown", onDocMouseDown, true); } catch (e) { /* ignore */ }
      try { selDoc.removeEventListener("selectionchange", onSelChange); } catch (e) { /* ignore */ }
      try { selDoc.removeEventListener("keydown", onKeyDown, true); } catch (e) { /* ignore */ }
    };

    const draw = async () => {
      if (!state.doc) return;
      // 取消上一次还没画完的渲染：连续缩放/翻页时不必等旧帧画完。
      // （旧实现用 state.busy 直接 return，连按 + 时第 2、3 次会被丢弃，
      //   画面停在第一次的缩放值上，看起来像"卡住后跳一下"。）
      if (state.renderTask) {
        try { state.renderTask.cancel(); } catch (e) { /* 已结束 */ }
        state.renderTask = null;
      }
      const token = (state.drawToken = (state.drawToken || 0) + 1);
      const alive = () => token === state.drawToken;   // 已被更新的请求顶替
      state.busy = true;
      try {
        const page = await state.doc.getPage(state.page);
        if (!alive()) return;
        const vp1 = page.getViewport({ scale: 1 });
        const availW = Math.max(200, scroll.clientWidth - 32);
        const availH = Math.max(200, scroll.clientHeight - 32);
        const baseScale = state.fit === "page"
          ? Math.min(availW / vp1.width, availH / vp1.height)
          : availW / vp1.width;
        const scale = Math.max(0.2, baseScale * state.zoom);
        const vp = page.getViewport({ scale });
        pageEl.empty();
        pageEl.style.width = Math.floor(vp.width) + "px";
        pageEl.style.height = Math.floor(vp.height) + "px";
        const ratio = window.devicePixelRatio || 1;
        const canvas = pageEl.createEl("canvas");
        canvas.width = Math.floor(vp.width * ratio);
        canvas.height = Math.floor(vp.height * ratio);
        canvas.style.width = Math.floor(vp.width) + "px";
        canvas.style.height = Math.floor(vp.height) + "px";
        const ctx = canvas.getContext("2d");
        ctx.fillStyle = "#ffffff";
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.scale(ratio, ratio);
        const task = page.render({ canvasContext: ctx, viewport: vp, background: "#ffffff", intent: "display" });
        state.renderTask = task;
        await task.promise;
        // 只清自己的引用：期间可能已被新请求接管，别把新任务弄丢
        if (state.renderTask === task) state.renderTask = null;
        if (!alive()) return;   // 渲染期间又来了新请求，旧帧直接丢弃
        try {
          const { TextLayerBuilder } = await this.plugin.loadPdfViewer(state.base);
          const layer = new TextLayerBuilder({
            pdfPage: page,
            onAppend: (div) => {
              div.style.setProperty("--scale-factor", String(scale));
              div.style.width = Math.floor(vp.width) + "px";
              div.style.height = Math.floor(vp.height) + "px";
              pageEl.appendChild(div);
            },
          });
          await layer.render({ viewport: vp });
        } catch (e) { console.debug("[vns] PDF 文本层失败", e.message); }
        // 文本层是不是真的生成了：扫描件没有文字层，那就只能看、选不出字
        const spanCount = pageEl.querySelectorAll(".textLayer span").length;
        if (!spanCount) {
          pageEl.createDiv({
            cls: "vns-pdf-notext",
            text: "这一页是图片（没有文字层），拖选拿不到字 —— 可以点上方「OCR 本页」识别成文字",
          });
        }
        // 诊断探针：尺寸/字号/文本层条数写进 .vns/pdf-probe.json，下次出问题可以直接看数据
        try {
          const first = pageEl.querySelector(".textLayer span");
          this.plugin.writePdfProbe({
            at: new Date().toISOString(),
            file: title,
            page: state.page,
            scale: Number(scale.toFixed(3)),
            dpr: ratio,
            spans: spanCount,
            fontHeight: first ? (first.style.getPropertyValue("--font-height") || "") : "",
            fontSize: first ? (selWin.getComputedStyle ? selWin.getComputedStyle(first).fontSize : "") : "",
            textLayerCss: !!selDoc.querySelector("style[data-vns-pdfviewer]"),
          }).catch(() => {});
        } catch (e) { /* 探针失败不影响阅读 */ }
        zoomEl.setText(Math.round(scale * 100) + "%");
        pageNoEl.value = String(state.page);
        countEl.setText("/ " + state.doc.numPages);
        prevBtn.disabled = state.page <= 1;
        nextBtn.disabled = state.page >= state.doc.numPages;
        this.setStatus("PDF：" + title);
      } catch (e) {
        // 被新请求顶替，或被 cancel() 打断，都不算错误
        if (!alive()) return;
        if (e && (e.name === "RenderingCancelledException" || /cancel/i.test(String(e.message || "")))) return;
        this.setStatus("这页渲染失败：" + ((e && e.message) || e));
      } finally {
        // 只有最新那次请求才复位 busy，否则旧 draw 会把新 draw 的状态清掉
        if (alive()) state.busy = false;
      }
    };
    pageNoEl.onchange = () => { state.page = clampPage(Number(pageNoEl.value) || 1); draw(); };

    if (this._pdfResize) window.removeEventListener("resize", this._pdfResize);
    this._pdfResize = () => { if (state.fit !== "zoom") setTimeout(() => draw(), 200); };
    window.addEventListener("resize", this._pdfResize);

    try {
      this.setStatus("正在加载 PDF：" + title);
      state.base = await this.plugin.pdfAssetBase();
      state.pdfjs = await this.plugin.loadPdfjs(state.base);
      const pdfUrl = await this.plugin.localMediaUrl(abs);
      state.doc = await state.pdfjs.getDocument({
        url: pdfUrl,
        cMapUrl: state.base + "cmaps/",
        cMapPacked: true,
        standardFontDataUrl: state.base + "standard_fonts/",
        wasmUrl: state.base + "wasm/",
        ...(this.plugin.settings.pdfColor === "noicc" ? {} : { iccUrl: state.base + "iccs/" }),
        isEvalSupported: false,
      }).promise;
      countEl.setText("/ " + state.doc.numPages);
      await draw();
    } catch (e) {
      this.pdfFallbackChoice(abs, title, "内置阅读器打不开：" + ((e && e.message) || e));
    }
  }

  /** 内嵌阅读器不可用时的退路：复制到库内 或 系统程序打开 */
  pdfFallbackChoice(abs, title, reason) {
    this.stage.empty();
    const wrap = this.stage.createDiv({ cls: "vns-doc" });
    const body = wrap.createDiv({ cls: "vns-doc-body" });
    body.createEl("h3", { text: title });
    body.createEl("p", { text: (reason ? reason + "。" : "") + "PDF 可以这样打开：" });
    const row = body.createDiv({ cls: "vns-doc-row" });
    const b1 = row.createEl("button", { cls: "vns-btn mod-cta", text: "复制到库内并用 Obsidian 打开" });
    b1.onclick = () => this.importPdfToVault(abs, title);
    const b2 = row.createEl("button", { cls: "vns-btn", text: "用系统程序打开" });
    b2.onclick = () => this.openWithSystem(abs);
  }

  /** 复制到库内再交给 Obsidian 的 PDF 阅读器 */
  async importPdfToVault(absPath, title) {
    const fsMod = nodeFs;
    try {
      const st = fsMod.statSync(absPath);
      if (st.size > 80 * 1024 * 1024) { new Notice("文件超过 80 MB，建议用系统程序打开", 8000); return; }
      const folder = "本地文件";
      await ensureFolder(this.app, folder);
      const base = String(title || "文档").replace(/\.pdf$/i, "");
      const dest = uniquePath(this.app, folder, base, "pdf");
      await this.app.vault.createBinary(dest, fsMod.readFileSync(absPath));
      const f = this.app.vault.getAbstractFileByPath(dest);
      new Notice("已复制到 " + dest + "，正在打开…", 5000);
      if (f instanceof TFile) this.app.workspace.getLeaf(false).openFile(f);
      this.setStatus("已复制并打开：" + dest);
    } catch (e) {
      new Notice("复制失败：" + ((e && e.message) || e), 9000);
    }
  }

  /** 交给系统默认程序（只读打开，不复制） */
  openWithSystem(absPath) {
    try {
      const electron = require("electron");
      if (electron.shell && electron.shell.openPath) {
        electron.shell.openPath(absPath);
        this.setStatus("已交给系统程序打开");
      } else {
        new Notice("拿不到系统打开能力，请手动打开：" + absPath, 9000);
      }
    } catch (e) {
      new Notice("打不开：" + ((e && e.message) || e), 8000);
    }
  }

  /** 打开磁盘上的文件（不在 vault 里）：音视频播放，文档/PDF 用阅读视图 */
  async loadLocalPath(rawPath, startAt) {
    const abs = String(rawPath || "").trim().replace(/^file:\/\/\/?/i, "");
    if (!abs) { new Notice("没有路径"); return; }
    const ext = abs.split(".").pop().toLowerCase();
    if (DOC_TEXT_EXT.includes(ext)) return this.showLocalDoc(abs);
    if (ext === "pdf") return this.showLocalPdf(abs);
    if (ext === "epub") {
      new Notice("EPUB 用命令「拆书：书籍转章节笔记」导入（会按章节拆成笔记）", 9000);
      return;
    }
    if (DOC_EXT.includes(ext)) {
      new Notice("这个格式暂不支持直接打开（doc/docx/rtf）：先另存为 md 或 pdf 再试", 9000);
      return;
    }
    this.setStatus("准备本地文件…");
    try {
      const url = await this.plugin.localMediaUrl(abs);
      const title = abs.split(/[\\/]/).pop();
      this.urlInput.value = abs;
      this.mountNativePlayer(url, { startAt, title });
      this.loadSummaryPanel().catch(() => {});
      this.setStatus("本地文件：" + title);
    } catch (e) {
      const msg = (e && e.message) || String(e);
      this.setStatus("打不开：" + msg);
      new Notice(`打不开这个文件：${msg}`, 9000);
      this.showEmpty("文件不可读：" + msg);
    }
  }

  /** 「本地」按钮的回调：库内 TFile 或磁盘路径，按扩展名分发 */
  loadLocalPicked(sel, startAt) {
    if (!sel) return;
    const ext = String(sel.isExternal ? sel.path : (sel.extension || "")).split(".").pop().toLowerCase();
    if (ext === "md" || ext === "markdown") {
      // 库内 md 直接交给 Obsidian 打开；磁盘 md 在播放器里渲染
      if (!sel.isExternal && sel instanceof TFile) { this.app.workspace.getLeaf(false).openFile(sel); return; }
      return this.showLocalDoc(sel.path);
    }
    if (sel.isExternal) return this.loadLocalPath(sel.path, startAt);
    if (sel instanceof TFile) {
      if (DOC_EXT.includes(ext) && !VIDEO_EXT.includes(ext)) return this.showLocalDoc(this.app.vault.getResourcePath(sel));
      return this.loadFile(sel, startAt);
    }
  }

  loadFile(file, startAt) {
    const link = { kind: "file", id: file.path, url: file.path, title: file.basename, file };
    this.attach(link, startAt);
  }

  async fillMeta(link) {
    try {
      const meta = await this.plugin.fetchMeta(link);
      Object.assign(link, meta);
    } catch (e) { /* 元数据拿不到不影响播放 */ }
  }

  /**
   * 网盘在线播放地址 → 插件自绘播放器：
   * 隐藏 webview 跑一次播放页拿到 m3u8 → 经本机 /hls 代理 → hls.js 喂给 <video>。
   * 成功的话倍速/进度/时间戳/转写和本地文件完全一样；失败退回内嵌浏览器。
   */
  async tryNetdiskNative(link, startAt, kind) {
    this.setStatus("解析网盘播放流…");
    const mode = kind || "play";
    this.showStageHint(mode === "share"
      ? "网盘分享链接：先看是不是你自己的分享，再在你网盘里找到这个文件取播放地址…"
      : "网盘播放页：正在取播放地址（要跑一次百度页面）…");
    const token = (this._netdiskToken = (this._netdiskToken || 0) + 1);
    try {
      let minted = null;
      let title = "";
      if (mode === "share") {
        // 只有本人的分享才能在自己网盘里定位到原文件；不是就返回 null，退回内嵌浏览器
        const hit = await this.plugin.resolveBaiduShareToHls(link.url, link.name);
        if (token !== this._netdiskToken || this.link !== link) return;
        if (!hit) throw new Error("这条分享不是你自己的（或找不到同名文件），只能在内嵌浏览器里看");
        minted = { url: hit.playlistUrl, text: hit.text };
        title = hit.name;
      } else {
        if (!this.plugin.baiduPlayPath(link.url)) throw new Error("这个网盘地址里没有文件路径（#/video?path=…）");
        minted = await this.plugin.mintBaiduHls(link.url);
        if (token !== this._netdiskToken || this.link !== link) return;
      }
      if (!minted || !minted.text) throw new Error("没取到播放地址（这个账号可能没有该文件的播放权限）");
      const src = await this.plugin.publishHls(minted.url, minted.text);
      // 标题用文件名：fetchMeta 对网盘只能给个占位名（页面是 JS 壳）
      if (!title) title = this.plugin.baiduPlayPath(link.url).split("/").pop() || "";
      if (!title) title = link.title || "网盘视频";
      link.mediaUrl = minted.url;
      link.title = title;
      this.updateMeta(link);
      this.mountNativePlayer(src, { startAt, title, hls: true });
      this.setStatus(mode === "share" ? "网盘直连播放（分享链接）" : "网盘直连播放");
      this.loadSummaryPanel().catch(() => {});
    } catch (e) {
      if (token !== this._netdiskToken || this.link !== link) return;
      // 不是本人分享这种「正常回落」不用报错打扰，直接进内嵌浏览器
      if (mode !== "share") new Notice(`网盘直连播放失败：${(e && e.message) || e}`, 9000);
      this.mountWebview(link, startAt);
    }
  }

  /** 播放器占据舞台时的单行提示（原生播放器没有 webview 那行 hint） */
  showStageHint(text) {
    if (!this.stage) return;
    this.webviewWarnEl = this.stage.createDiv({ cls: "vns-webview-hint", text });
  }

  attach(link, startAt) {
    this.link = link;
    this.notePath = null;
    this.lastKnownTime = 0;
    this._netdiskToken = (this._netdiskToken || 0) + 1;   // 作废上一次还没回来的网盘取流
    this.destroyHls();
    if (this.timer) clearInterval(this.timer);
    this.destroyPlayerChrome();
    this.resetStageAspect();
    this.stage.empty();
    this.stage.removeClass("is-webview");
    // 阅读模式：公众号 / 普通网页 —— 整块工作区只放原文，只保留底部三个按钮
    // （对应 styles.css 的 .vns-reader；抖音有沉浸模式、网盘后续单独处理）
    this.contentEl.toggleClass("vns-reader", ["weixin", "web"].includes(link.kind));
    this.contentEl.removeClass("vns-reader-doc");
    // 阅读模式底部按钮要避开 Obsidian 自己的状态栏（它盖在内容最底部）
    try {
      const sbEl = document.querySelector(".status-bar");
      const sbH = sbEl ? Math.round(sbEl.getBoundingClientRect().height) : 0;
      this.contentEl.style.setProperty("--vns-statusbar", (sbH > 0 ? sbH : 0) + "px");
    } catch (e) { /* ignore */ }



    this.webviewEl = null;
    this.webviewWarnEl = null;
    this.videoEl = null;
    this.audioEl = null;
    this.iframeEl = null;
    this.setStatus("加载中…");
    this.updateMeta(link);
    this.hideQualityMenu();

    if (link.kind === "file") {
      const f = link.file || this.app.vault.getAbstractFileByPath(normalizePath(link.url));
      if (f instanceof TFile) {
        this.urlInput.value = f.path;
        this.mountNativePlayer(this.app.vault.getResourcePath(f), { startAt, title: link.title });
        this.loadSummaryPanel().catch(() => {});
        return;
      }
      // 磁盘上的文件（不在 vault 里）：交给本机媒体服务
      if (/^[A-Za-z]:[\\/]/.test(String(link.url || ""))) { this.loadLocalPath(link.url, startAt); return; }
      this.showEmpty("文件不可读");
      this.setStatus("文件不可读");
      return;
    }

    if (link.kind === "douyin") {
      this.urlInput.value = link.url;
      // 抖音一律走直链原生播放：内嵌浏览器裁切 / 沉浸那套已移除
      this.loadDouyinNative(link, startAt);
      return;
    }

    // 网盘分享页是 JS 渲染的文件列表，没有「正文」可读：抓 HTML 只会得到空壳，
    // 所以不走阅读视图，直接进内嵌浏览器（链接里已带 ?pwd=，页面会自己解锁）
    if (link.kind === "netdisk") {
      this.urlInput.value = link.url;
      // 网盘自己的「在线播放」地址（/play/video#/video?path=…）：能换成 HLS 就进插件播放器，
      // 拿不到再退回内嵌浏览器。分享链接没有权限直接取流，仍然走内嵌浏览器。
      if (this.plugin.settings.netdiskNative !== false) {
        if (this.plugin.isBaiduPlayUrl(link.url)) { this.tryNetdiskNative(link, startAt, "play"); return; }
        if (this.plugin.isBaiduShareUrl(link.url)) { this.tryNetdiskNative(link, startAt, "share"); return; }
      }
      this.mountWebview(link, startAt);
      this.loadSummaryPanel().catch(() => {});
      return;
    }

    if (["web", "weixin"].includes(link.kind)) {
      this.urlInput.value = link.url;
      // 默认只显示正文；想要原网页就在设置里切回「原网页」
      // 从笔记里点 source 进来时强制正文（opts.reader），不受设置影响
      if (this._forceReader || (this.plugin.settings.readerMode || "body") === "body") {
        this._forceReader = false;
        this.mountReaderBody(link);
        this.loadSummaryPanel().catch(() => {});
        return;
      }
      if (this.plugin.settings.webviewPages !== false) {
        this.mountWebview(link, startAt);
        this.loadSummaryPanel().catch(() => {});
        return;
      }
    }

    if (link.kind === "bilibili" && this.plugin.settings.biliNative) {
      this.urlInput.value = link.url;
      this.loadBilibili(link, startAt);
      return;
    }

    if (link.kind === "direct") {
      this.urlInput.value = link.url;
      this.mountNativePlayer(link.url, { startAt, title: link.title });
      this.loadSummaryPanel().catch(() => {});
      return;
    }

    const src = embedFor(link, startAt);
    this.urlInput.value = link.url;
    if (!src) {
      this.showEmpty(`${link.kind} 类型的链接无法内嵌播放，可「生成笔记」后跳浏览器观看`);
      this.setStatus("不支持内嵌播放");
      return;
    }
    this.mountIframe(src);
    this.setStatus("就绪");
    this.loadSummaryPanel().catch(() => {});
  }

  /** 抖音：直链原生播放（0.9.9）；解析失败或用户点「抖音原页」时回退内嵌原页 */
  async loadDouyinNative(link, startAt) {
    const raw = String((link && link.url) || "");
    const m = raw.match(/(?:video|note)\/(\d{6,})/);
    const id = m ? m[1] : (raw.match(/(\d{6,})/) || [])[1];
    this.douyinUrls = null;
    this.douyinUrlIdx = 0;
    this._douyinReResolved = false;
    if (!id) {
      new Notice("抖音链接里没有作品 id，无法解析直链", 6000);
      this.setStatus("链接里没有作品 id");
      return;
    }
    this.setStatus("获取抖音直链…");
    let r = {};
    try { r = await this.plugin.resolveDouyinPlay(id); } catch (e) { r = { err: String((e && e.message) || e) }; }
    const urls = ((r && r.urls) || []).filter(Boolean);
    this.douyinUrls = urls.slice(0, 6);
    this.douyinUrlIdx = 0;
    if (!this.douyinUrls.length) {
      console.debug("[vns] 抖音直链解析失败", r && r.err);
      this.setStatus("抖音直链取不到");
      new Notice(`抖音直链取不到${(r && r.err) ? `（${r.err}）` : ""}，可到浏览器里看`, 8000);
      this.showEmpty("抖音直链没取到：先在抖音里登录一次再试，或直接到浏览器打开这条视频。");
      const openBtn = this.stage.createEl("button", { cls: "vns-empty-btn", text: "在浏览器打开" });
      openBtn.addEventListener("click", () => { try { window.open(link.url); } catch (e) { /* ignore */ } });
      return;
    }
    this.mountNativePlayer(this.douyinUrls[0], {
      startAt,
      title: link.title,
      poster: (r && r.cover) || "",
    });
    this.loadSummaryPanel().catch(() => {});
    this.setStatus("直链播放");
  }

  /** 抖音直链失效：换下一条；全部用完返回 false */
  retryDouyinUrl() {
    if (!(this.douyinUrls && this.douyinUrls.length)) return false;
    if (this.douyinUrlIdx + 1 >= this.douyinUrls.length) return false;
    this.douyinUrlIdx += 1;
    const at = this.currentTime() || 0;
    const base = this._nativeOpts || {};
    this.mountNativePlayer(this.douyinUrls[this.douyinUrlIdx], {
      startAt: at > 1 ? at : undefined,
      title: this.link && this.link.title,
      poster: base.poster || "",
      extraButtons: base.extraButtons || [],
    });
    return true;
  }

  /** 当前音量（原生播放器；webview 模式返回 1 不影响） */
  volumeNow() {
    return this.videoEl ? this.videoEl.volume : 1;
  }

  /** 创建自绘竖向音量条（纯 div，外观完全可控，不受原生控件样式干扰）
   *  返回 { root, setValue, getValue }；onInput(pct0to100) 在拖动时回调 */
  makeVolTrack(container, onInput) {
    const root = container.createDiv({ cls: "vns-vtrack" });
    root.createDiv({ cls: "vns-vtrack-rail" });
    const fill = root.createDiv({ cls: "vns-vtrack-fill" });
    const knob = root.createDiv({ cls: "vns-vtrack-knob" });
    let pct = 100;
    const H = 56;
    // 自绘滑块按 slider 角色补齐键盘 / 读屏语义；指针事件同时覆盖鼠标、触屏和触控笔
    root.setAttribute("role", "slider");
    root.setAttribute("tabindex", "0");
    root.setAttribute("aria-label", "音量");
    root.setAttribute("aria-valuemin", "0");
    root.setAttribute("aria-valuemax", "100");
    root.setAttribute("aria-valuenow", "100");
    root.setAttribute("aria-valuetext", "100%");
    const setValue = (v) => {
      pct = Math.min(100, Math.max(0, Number(v) || 0));
      fill.style.height = `${pct}%`;
      knob.style.bottom = `${pct}%`;
      root.setAttribute("aria-valuenow", String(Math.round(pct)));
      root.setAttribute("aria-valuetext", `${Math.round(pct)}%`);
      if (container && container.dataset) container.dataset.volNum = String(Math.round(pct));
    };
    let dragging = false;
    const fromRatio = (ratio) => {
      setValue(Math.min(1, Math.max(0, Number(ratio) || 0)) * 100);
      if (onInput) onInput(Math.round(pct));
    };
    const fromY = (clientY) => {
      const rect = root.getBoundingClientRect();
      fromRatio((rect.bottom - clientY) / H);
    };
    root.addEventListener("keydown", (ev) => {
      const dir = ev.key === "ArrowUp" || ev.key === "ArrowRight" ? 1 : ev.key === "ArrowDown" || ev.key === "ArrowLeft" ? -1 : 0;
      if (dir) { ev.preventDefault(); fromRatio((pct + dir * 5) / 100); return; }
      if (ev.key === "Home") { ev.preventDefault(); fromRatio(1); }
      else if (ev.key === "End") { ev.preventDefault(); fromRatio(0); }
    });
    root.addEventListener("pointerdown", (ev) => {
      if (ev.pointerType === "mouse" && ev.button !== 0) return;
      ev.preventDefault(); ev.stopPropagation();
      try { root.setPointerCapture(ev.pointerId); } catch (e) { /* ignore */ }
      dragging = true;
      fromY(ev.clientY);
    });
    root.addEventListener("pointermove", (ev) => { if (dragging) fromY(ev.clientY); });
    const endDrag = () => { dragging = false; };
    root.addEventListener("pointerup", endDrag);
    root.addEventListener("pointercancel", endDrag);
    root.addEventListener("lostpointercapture", endDrag);
    root.addEventListener("click", (ev) => ev.stopPropagation());
    setValue(100);
    return { root, setValue, getValue: () => pct };
  }

  /** 同步自绘竖轨 + 浮层数字 */
  syncVolTrack(track, v) {
    if (track && typeof track.setValue === "function") track.setValue((Number(v) || 0) * 100);
  }

  /** B站：直链原生播放，失败自动回退 iframe */
  async loadBilibili(link, startAt) {
    try {
      const stream = await this.plugin.resolveBiliStream(link);
      this.biliStream = stream;
      this.setStatus("已解析直链，正在加载…");
      const extraButtons = [{
        label: "B站原页",
        title: "切到 B站内嵌播放器（可看弹幕、评论）",
        fn: () => this.switchToBiliEmbed(),
      }];
      if (stream.mode === "dash") {
        const pick = this.plugin.pickDashStream(stream, stream.current);
        if (!pick.videoUrl) throw new Error("DASH 没有可用视频流");
        const vUrl = await this.plugin.mediaProxyUrl(pick.videoUrl);
        const aUrl = pick.audioUrl ? await this.plugin.mediaProxyUrl(pick.audioUrl) : "";
        this.mountNativePlayer(vUrl, {
          startAt,
          title: link.title,
          audioSrc: aUrl,
          qualities: stream.qualities,
          currentQn: pick.qn,
          extraButtons,
        });
      } else {
        const first = stream.durl[0];
        if (!first || !first.url) throw new Error("没有可用播放地址");
        const dUrl = await this.plugin.mediaProxyUrl(first.url);
        this.mountNativePlayer(dUrl, {
          startAt,
          title: link.title,
          qualities: stream.qualities,
          currentQn: stream.current,
          extraButtons,
        });
      }
      this.setStatus("就绪");
    } catch (e) {
      try {
        nodeFs.writeFileSync(
          nodePath.join(nodeOs.tmpdir(), "vns-bili-fail.json"),
          JSON.stringify({
            at: new Date().toISOString(),
            version: this.plugin.manifest.version,
            bvid: link.id,
            page: link.page || 1,
            err: String((e && e.message) || e),
            refererOk: !!this.plugin._biliRefererOk,
            hasCookie: !!this.plugin.biliCookieHeader(),
            cid: link.cid || "",
          }, null, 2),
        );
      } catch (e2) { /* ignore */ }
      console.debug("[vns] B站 直链失败，回退 iframe", e.message);
      this.setStatus("直链失败，已回退内嵌播放器");
      if (!this.plugin._biliRefererOk) {
        new Notice(`B站 直链失败（Referer 注入未生效，这是 Electron 权限问题）：${e.message}`, 10000);
      } else {
        new Notice(`B站 直链解析失败，已回退内嵌播放器：${e.message}`, 8000);
      }
      this.biliStream = null;
      this.mountIframe(embedFor(link, startAt));
    }
  }

  /** 原生直链 → B站 内嵌播放器（保留进度） */
  switchToBiliEmbed() {
    if (!this.link) return;
    const t = this.currentTime() || 0;
    this.biliStream = null;
    this.mountIframe(embedFor(this.link, t));
    this.setStatus("B站原页（内嵌）");
    this.loadSummaryPanel().catch(() => {});
  }

  /** 切换 B站 画质 */
  async switchBiliQuality(qn) {
    if (!this.link || this.link.kind !== "bilibili") return;
    this.hideQualityMenu();
    const current = this.videoEl ? this.videoEl.currentTime : this.lastKnownTime;
    const wasPlaying = this.videoEl ? !this.videoEl.paused : false;
    try {
      const stream = await this.plugin.resolveBiliStream(this.link, qn);
      this.biliStream = stream;
      if (stream.mode === "dash") {
        const pick = this.plugin.pickDashStream(stream, qn);
        if (!pick.videoUrl) throw new Error(`${biliQualityLabel(qn)} 没有可用流`);
        const vUrl = await this.plugin.mediaProxyUrl(pick.videoUrl);
        const aUrl = pick.audioUrl ? await this.plugin.mediaProxyUrl(pick.audioUrl) : "";
        this.mountNativePlayer(vUrl, {
          startAt: current,
          title: this.link.title,
          audioSrc: aUrl,
          qualities: stream.qualities,
          currentQn: pick.qn,
          autoplay: wasPlaying,
        });
      } else {
        this.mountNativePlayer(stream.durl[0].url, {
          startAt: current,
          title: this.link.title,
          qualities: stream.qualities,
          currentQn: stream.current,
          autoplay: wasPlaying,
        });
      }
      this.setStatus(`已切换到 ${biliQualityLabel(qn)}`);
    } catch (e) {
      new Notice(`切换画质失败：${e.message}`, 6000);
    }
  }

  /** 内嵌 webview 播放：抖音、以及 iframe 常被 X-Frame-Options / 反嵌脚本挡住的普通网页 */
  mountWebview(link, startAt) {
    const url = link.url;
    link.url = url;
    this.stage.addClass("is-webview");
    const hint = link.kind === "netdisk"
      ? `${netdiskSite(url)}分享页加载中（链接里带提取码时会自动解锁；点视频文件即可播放，需要登录就在页面里登录一次）…`
      : "网页加载中（内嵌浏览器，可播放被 iframe 拦截的视频）…";
    this.webviewWarnEl = this.stage.createDiv({ cls: "vns-webview-hint", text: hint });
    this.webviewEl = this.plugin.createDouyinWebview(this.stage, url, link.kind);
    this.webviewEl.addEventListener("did-fail-load", (ev) => {
      if (ev && (ev.errorCode === -3 || ev.errorCode === 0)) return;
      if (this.webviewWarnEl) this.webviewWarnEl.setText(`页面加载失败：${ev && ev.errorDescription}`);
    });
    this.webviewEl.addEventListener("dom-ready", () => {
      this.applySavedVolume();
      this.installWebviewKeys();
      setTimeout(() => this.installWebviewKeys(), 1200);
      setTimeout(() => this.applySavedVolume(), 2500);
      this.onWebviewReady(link, startAt);
      if (link.kind === "netdisk") this.installNetdiskAssist(link);
      // 页面每次加载/跳转都会新建 <video>，倍速要重新补一次
      const savedRate = Number(this.plugin.settings.playRate) || 1;
      if (Math.abs(savedRate - 1) > 0.01) setTimeout(() => this.applyWvRate(savedRate), 2200);
    });
    this.webviewEl.addEventListener("did-finish-load", () => {
      this.installWebviewKeys();
      if (link.kind === "netdisk") this.installNetdiskAssist(link);
    });
    this.mountWebviewControls();
    this.startTick(1000);
    this.updateClock();
  }

  /**
   * 网盘分享页小修补（目前针对百度）：
   *  1) 页面点视频/文件是 window.open 新窗口，Electron webview 里会被拦掉 —— 改成当前页跳转，
   *     这样预览播放器能留在 webview 里，后面的 <video> 轮询才拿得到地址。
   *  2) 万一还停在「请输入提取码」，替用户把 pwd 填上并提交（URL 带 ?pwd= 时百度通常自己会做）。
   *  3) 顺手把分享名读回来当标题，免得标题栏只有一串分享码。
   */
  installNetdiskAssist(link) {
    if (!this.webviewEl || !/pan\.baidu\.com/i.test(link.url)) return;
    const code = JSON.stringify(link.pwd || "");
    const js = `(() => {
      if (!window.__vnsNetdisk) {
        window.__vnsNetdisk = 1;
        const rawOpen = window.open;
        window.open = function (u) {
          if (typeof u === 'string' && u) { location.href = u; return null; }
          return rawOpen ? rawOpen.apply(window, arguments) : null;
        };
        document.addEventListener('click', (e) => {
          const a = e.target && e.target.closest ? e.target.closest('a[target=_blank]') : null;
          if (a && a.href) { e.preventDefault(); location.href = a.href; }
        }, true);
      }
      const pwd = ${code};
      const inp = document.querySelector('#accessCode, input[type=password]');
      if (inp && pwd && !inp.value) {
        inp.value = pwd;
        inp.dispatchEvent(new Event('input', { bubbles: true }));
        inp.dispatchEvent(new Event('change', { bubbles: true }));
        const btn = document.querySelector('#submitBtn, .g-submit, input[type=submit]');
        if (btn) btn.click();
      }
      const el = document.querySelector('.share-name, .filename');
      return JSON.stringify({
        name: el ? (el.textContent || '').trim().slice(0, 80) : '',
        pwdBox: !!document.querySelector('#accessCode, input[type=password]'),
        // 只认真有画面的 <video>：百度所有者视图里那个空壳 <video> 不能算「找到播放器」
        video: Array.from(document.querySelectorAll('video')).some((x) => x.videoWidth > 0),
      });
    })()`;
    const tick = async () => {
      if (!this.webviewEl || this.link !== link) return;
      const raw = await this.webviewExec(js);
      if (!raw) return;
      try {
        const st = JSON.parse(raw);
        const placeholder = `${netdiskSite(link.url)}分享`;
        if (st.name && this.link && (!this.link.title || this.link.title === placeholder)) {
          this.link.title = st.name;
          this.updateMeta(this.link);
        }
        if (this.webviewWarnEl && st.video) this.webviewWarnEl.setText("找到播放器：可以直接打时间戳 / 生成笔记");
      } catch (e) { /* 页面还没渲染好 */ }
    };
    [0, 800, 2000, 4000].forEach((d) => setTimeout(tick, d));
  }

  /** 统一定时器入口：重复挂载时先清掉旧的，避免多个 interval 同时 tick */
  startTick(ms) {
    if (this.timer) { try { clearInterval(this.timer); } catch (e) { /* ignore */ } }
    this.timer = setInterval(() => this.tick(), ms);
  }

  resetStageAspect() {
    this.stageAspect = 0;
    if (!this.stage) return;
    this.stage.style.width = "";
    this.stage.style.height = "";
  }

  async onWebviewReady(link, startAt) {
    const wv = this.webviewEl;
    if (!wv) return;
    this.setStatus("内嵌页面已就绪，正在找播放器…");
    try {
      await wv.executeJavaScript(
        "(() => { const v = document.querySelector('video'); if (v) { v.muted = false; v.play().catch(() => {}); } return 1; })()", true);
    } catch (e) { /* 页面可能还没渲染完，轮询里会再试 */ }
    if (startAt > 2) this.webviewSeek(startAt);

    const started = Date.now();
    const poll = async () => {
      if (!this.webviewEl || this.webviewEl !== wv || !this.link) return;
      const st = await this.plugin.readDouyinState(wv);
      const media = this.plugin.pickDouyinMedia(st);
      if (media) {
        this.link.mediaUrl = media;
        if (st.dur) this.link.duration = st.dur;
        if (this.webviewWarnEl) {
          this.webviewWarnEl.setText(`已连通播放器${st.dur ? `（${fmtTime(st.dur)}）` : ""}：可直接打时间戳 / 生成笔记`);
        }
        this.setStatus("就绪");
        if (link.kind === "douyin") this.plugin.harvestDouyinCookies(wv).catch(() => {});
        return;
      }
      if (Date.now() - started < 25000) {
        if (this.webviewWarnEl && /加载中/.test(this.webviewWarnEl.textContent || "")) {
          this.webviewWarnEl.setText("页面已加载，等待播放器就绪…（点一下画面里的播放键会更快）");
        }
        setTimeout(poll, 900);
      } else {
        if (link.kind === "douyin") this.plugin.harvestDouyinCookies(wv).catch(() => {});
        if (!(st && st.hasVideo)) this.setStatus("没找到可播放的画面");
        if (this.webviewWarnEl) {
          this.webviewWarnEl.setText(link.kind === "netdisk"
            ? "没拿到能播的流：百度对未登录只给 90 秒试看，登录成分享者本人时又只给「管理视图」。要看完整版先「保存到网盘」，再从网盘打开或下载到本地播放"
            : (st && st.hasVideo
              ? "有播放器但还没拿到地址：点一下画面里的播放键试试"
              : "页面已加载（没找到 <video>）：视频可能需要登录或点播放"));
        }
      }
    };
    setTimeout(poll, 700);
  }

  /** 在 webview 里执行一段 JS（失败静默返回 null） */
  /**
   * 阅读视图「只显示正文」：抓页面 → 抽正文 → 清洗后直接渲染。
   * 抽不出来（登录墙 / 纯 JS 壳）就退回原网页 webview，不让用户对着空白。
   */
  async mountReaderBody(link) {
    this.contentEl.addClass("vns-reader");
    this.contentEl.removeClass("vns-reader-doc");
    const wrap = this.stage.createDiv({ cls: "vns-reader-body" });
    // 关键：把第三方 HTML 关进 Shadow DOM。
    // Obsidian 自己的主题规则进不到影子树里（这才是深色主题下文字发白的根源），
    // 反过来站点的样式也污染不到 Obsidian。CSS 变量仍然会继承进来。
    const shadow = (typeof wrap.attachShadow === "function") ? wrap.attachShadow({ mode: "open" }) : wrap;
    const tipEl = document.createElement("div");
    tipEl.className = "vns-doc-tip";
    tipEl.textContent = "正在提取正文…";
    const styleEl = document.createElement("style");
    styleEl.textContent = READER_SHADOW_CSS;
    // 用 Obsidian 自己阅读区的**实际计算色**做基准。
    // 深色主题下 --text-normal 未必等于正文观感色（部分主题单独覆写了 markdown 区），
    // 直接取 computedStyle 最稳。
    try {
      const probe = document.querySelector(".markdown-preview-view, .markdown-reading-view, .markdown-source-view, .cm-content")
        || document.body;
      const cs = getComputedStyle(probe);
      const extra = [];
      // 文字色与背景色必须取自同一个元素（Obsidian 阅读区）：
      // 以前背景取 document.body（在 Obsidian 里常是 transparent/错误色），
      // 字色取阅读区 → 字色与背景来源脱节，会出现黑字白底 / 浅字白底等对比度问题。
      if (cs && cs.color) extra.push(`.vns-doc-host { color: ${cs.color} !important; }`);
      const probeBg = cs ? cs.backgroundColor : "";
      if (probeBg && probeBg !== "rgba(0, 0, 0, 0)" && probeBg !== "transparent") {
        extra.push(`.vns-doc-host { background: ${probeBg}; }`);
      }
      extra.push(".vns-doc-host * { color: inherit !important; -webkit-text-fill-color: currentColor !important; opacity: 1 !important; }");
      extra.push(".vns-doc-host a { color: var(--link-color) !important; -webkit-text-fill-color: var(--link-color) !important; }");
      extra.push(".vns-doc-host th, .vns-doc-host td { color: inherit !important; }");
      styleEl.textContent = READER_SHADOW_CSS + "\n" + extra.join("\n");
    } catch (e) { /* 取不到就用主题变量兜底 */ }
    const setTip = (t) => { try { tipEl.textContent = t; } catch (e) { /* ignore */ } };
    try { shadow.replaceChildren(styleEl, tipEl); } catch (e) { try { wrap.setText(tipEl.textContent); } catch (e2) { /* ignore */ } }

    this.setStatus("正在提取正文…");
    const token = (this._readerToken = (this._readerToken || 0) + 1);
    const alive = () => token === this._readerToken;
    try {
      let html = "";
      try { html = await this.plugin.requestHtml(link.url); } catch (e) { html = ""; }
      if (!alive()) return;
      let clean = extractMainHtml(html, link.url);
      let textLen = htmlToText(clean).replace(/\s+/g, "").length;
      if (textLen < 200) {
        const t0 = Date.now();
        const tick = setInterval(() => {
          if (!alive()) { clearInterval(tick); return; }
          setTip(`用浏览器渲染中…（${Math.round((Date.now() - t0) / 1000)}s）`);
        }, 1000);
        setTip("用浏览器渲染中…（0s）");
        this.setStatus("用浏览器渲染中…");
        try {
          const viaWv = await this.plugin.fetchHtmlViaWebview(link.url, 8000);
          const clean2 = extractMainHtml(viaWv, link.url);
          const len2 = htmlToText(clean2).replace(/\s+/g, "").length;
          if (len2 > textLen) { clean = clean2; textLen = len2; }
        } finally { clearInterval(tick); }
      }
      if (!alive()) return;
      if (!clean) throw new Error("没提取到正文（可能需要登录）");
      const host = document.createElement("article");
      host.className = "vns-doc-host";
      host.innerHTML = clean;
      try { shadow.replaceChildren(styleEl, host); } catch (e) { wrap.innerHTML = clean; }
      // 链接走系统浏览器
      const links = (shadow.querySelectorAll ? shadow : wrap).querySelectorAll("a[href]");
      links.forEach((a) => {
        a.addEventListener("click", (ev) => {
          ev.preventDefault();
          const h = a.getAttribute("href");
          if (!h) return;
          try {
            const el = require("electron");
            if (el && el.shell && typeof el.shell.openExternal === "function") { el.shell.openExternal(h); return; }
          } catch (e) { /* 退到 window.open */ }
          try { window.open(h, "_blank"); } catch (e) { /* ignore */ }
        });
      });
      this.setStatus(textLen >= 200 ? `正文 ${textLen} 字` : `正文较短（${textLen} 字），可能被登录墙截断`);
    } catch (e) {
      if (!alive()) return;
      try { this.stage.empty(); } catch (e2) { /* ignore */ }
      new Notice("没能只提取正文，已回退到原网页：" + ((e && e.message) || e), 8000);
      this.mountWebview(link, 0);
    }
  }

  async webviewExec(code) {    const wv = this.webviewEl;
    if (!wv || typeof wv.executeJavaScript !== "function") return null;
    try { return await wv.executeJavaScript(code, true); } catch (e) { return null; }
  }

  /** 页面里可能有好几个 video（信息流/广告），取面积最大的那个 */
  webviewPickVideo() {
    return "const vids = Array.from(document.querySelectorAll('video')).filter((x) => x.videoWidth > 0 && x.videoHeight > 0).sort((a, b) => (b.videoWidth * b.videoHeight) - (a.videoWidth * a.videoHeight)); const v = vids[0] || document.querySelector('video');";
  }

  /**
   * 把快捷键装进 webview 自己的页面里。
   * 关键：焦点一旦落进 guest 页面，宿主的 keydown 收不到任何按键，
   * 所以必须由页面内部监听（空格/←→/↑↓/M），宿主侧只作兜底。
   */
  installWebviewKeys() {
    const js = `(() => {
      if (window.__vnsKeyInstalled) return 'already';
      window.__vnsKeyInstalled = true;
      const pick = () => { ${this.webviewPickVideo()} return v || null; };
      const onKey = (e) => {
        const t = e.target;
        const tag = t && t.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (t && t.isContentEditable)) return;
        const k = e.key;
        try {
          if (k === ' ' || k === 'k' || k === 'K') {
            const v = pick(); if (!v) return;
            e.preventDefault(); e.stopPropagation();
            if (v.paused) { v.muted = false; v.play().catch(() => {}); }
            else { v.pause(); setTimeout(() => { try { if (v && !v.paused) v.pause(); } catch (err) {} }, 350); }
            return;
          }
          if (k === 'ArrowLeft' || k === 'ArrowRight') {
            const v = pick(); if (!v) return;
            e.preventDefault(); e.stopPropagation();
            const d = (v.duration && isFinite(v.duration)) ? v.duration : 1e9;
            const to = (v.currentTime || 0) + (k === 'ArrowRight' ? 5 : -5);
            v.currentTime = Math.max(0, Math.min(d, to));
            return;
          }
          if (k === 'ArrowUp' || k === 'ArrowDown') {
            const v = pick(); if (!v) return;
            e.preventDefault(); e.stopPropagation();
            const base = v.muted ? 0 : (v.volume || 0);
            const nv = Math.min(1, Math.max(0, Math.round((base + (k === 'ArrowUp' ? 0.05 : -0.05)) * 100) / 100));
            v.volume = nv;
            if (nv > 0) v.muted = false;
            window.__vnsUserVol = nv;
            return;
          }
          if (k === 'm' || k === 'M') {
            const v = pick(); if (!v) return;
            e.preventDefault(); e.stopPropagation();
            v.muted = !v.muted;
          }
        } catch (err) {}
      };
      document.addEventListener('keydown', onKey, true);
      window.addEventListener('keydown', onKey, true);
      return 'ok';
    })()`;
    this.webviewExec(js).catch(() => {});
  }

  webviewSeek(sec) {
    const s = Math.max(0, sec || 0);
    this.lastKnownTime = s;
    this.webviewExec(`(() => { ${this.webviewPickVideo()} if (v) { v.muted = false; v.currentTime = ${s}; v.play().catch(() => {}); } return 1; })()`);
  }

  /** 抖音/网页 webview 播放时的常驻控制条：播放暂停 / ±5 秒 / 静音 / 音量 */
  mountWebviewControls() {
    this.destroyWebviewControls();
    if (!this.stage) return;
    const bar = this.stage.createDiv({ cls: "vns-wv-ctl" });
    this.wvCtl = bar;
    this.wireWebviewCtlAutoHide(bar);
    const mk = (label, title, fn) => {
      const b = bar.createEl("button", { cls: "vns-ctl-btn", text: label });
      if (title) b.title = title;
      b.addEventListener("click", (ev) => { ev.preventDefault(); ev.stopPropagation(); fn(); });
      return b;
    };
    this.wvBackBtn = mk("−5s", "后退 5 秒（←）", () => this.webviewSeek(Math.max(0, (this.lastKnownTime || 0) - 5)));
    this.wvPlayBtn = mk("", "播放 / 暂停（空格）", () => this.webviewTogglePlay());
    setCtlIcon(this.wvPlayBtn, "pause");
    this.wvFwdBtn = mk("+5s", "前进 5 秒（→）", () => this.webviewSeek((this.lastKnownTime || 0) + 5));
    const volWrap = bar.createDiv({ cls: "vns-wv-vol" });
    this.wvMuteBtn = mk("", "静音（M）", () => this.webviewToggleMute());
    setCtlIcon(this.wvMuteBtn, "volume-2");
    this.wvVolSlider = this.makeVolTrack(volWrap, (pct) => this.webviewSetVolume(pct / 100));
    this.wvVolLabel = null;   // 数字显示在浮层内，不再需要旁边横排标签
    // 倍速：百度/抖音页面的播放器只认 guest 里的 playbackRate，按钮改了它就等于换了统一播放器的倍速
    const savedRate = Number(this.plugin.settings.playRate) || 1;
    this.wvRate = savedRate;
    this.wvRateBtn = mk(savedRate.toFixed(savedRate % 1 === 0 ? 1 : 2) + "x", "播放速度", () => this.cycleWvRate());
    this.wvStateTimer = setInterval(() => this.syncWebviewState(), 800);
    this.bindWebviewKeys();
  }

  /** 键盘：空格 播放/暂停，← → ±5 秒，↑ ↓ 调音量，M 静音 */
  bindWebviewKeys() {
    if (this._wvKeyBound) return;
    this._wvKeyBound = true;
    const onKey = (ev) => this.handleWvKey(ev);
    if (this.containerEl) this.registerDomEvent(this.containerEl, "keydown", onKey);
    if (this.scope && typeof this.scope.register === "function") {
      const keys = [" ", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "m"];
      for (const k of keys) {
        try { this.scope.register([], k, (ev) => { const hit = this.handleWvKey(ev); return hit ? false : true; }); } catch (e) { /* ignore */ }
      }
    }
  }

  handleWvKey(ev) {
    if (!ev || !this.webviewEl) return false;
    const t = ev.target;
    if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return false;
    const cur = (this.wvVolSlider && this.wvVolSlider.getValue()) || 100;
    switch (ev.key) {
      case " ":
      case "k":
        ev.preventDefault(); this.webviewTogglePlay(); return true;
      case "ArrowLeft":
        ev.preventDefault(); this.webviewSeek(Math.max(0, (this.lastKnownTime || 0) - 5)); return true;
      case "ArrowRight":
        ev.preventDefault(); this.webviewSeek((this.lastKnownTime || 0) + 5); return true;
      case "ArrowUp":
        ev.preventDefault(); this.webviewSetVolume((cur + 5) / 100); return true;
      case "ArrowDown":
        ev.preventDefault(); this.webviewSetVolume((cur - 5) / 100); return true;
      case "m":
      case "M":
        ev.preventDefault(); this.webviewToggleMute(); return true;
      default: return false;
    }
  }

  /** webview 控制条自动隐藏：光标移出播放区、或静止 1.5s 就淡出（CSS: .vns-wv-idle） */
  wireWebviewCtlAutoHide(bar) {
    const stage = this.stage;
    if (!stage || !bar) return;
    const hide = () => {
      clearTimeout(this._wvIdleTimer);
      this._wvIdleTimer = null;
      if (!this._wvBarHover) stage.addClass("vns-wv-idle");
    };
    const wake = () => {
      stage.removeClass("vns-wv-idle");
      clearTimeout(this._wvIdleTimer);
      this._wvIdleTimer = setTimeout(hide, 1500);
    };
    this._wvWake = wake;
    this._wvHide = hide;
    bar.addEventListener("mouseenter", () => { this._wvBarHover = true; stage.removeClass("vns-wv-idle"); clearTimeout(this._wvIdleTimer); });
    bar.addEventListener("mouseleave", () => { this._wvBarHover = false; wake(); });
    // stage 是常驻的，只绑一次监听，靠 _wvWake/_wvHide 指向当前这条控制条
    if (!this._wvCtlWired) {
      this._wvCtlWired = true;
      stage.addEventListener("mousemove", () => { if (this._wvWake) this._wvWake(); });
      stage.addEventListener("mouseleave", () => { if (this._wvHide) this._wvHide(); });
    }
    wake();
  }

  destroyWebviewControls() {
    if (this.wvStateTimer) { clearInterval(this.wvStateTimer); this.wvStateTimer = null; }
    if (this._wvIdleTimer) { clearTimeout(this._wvIdleTimer); this._wvIdleTimer = null; }
    this._wvWake = null;
    this._wvHide = null;
    this._wvBarHover = false;
    if (this.stage) this.stage.removeClass("vns-wv-idle");
    if (this.wvCtl) { try { this.wvCtl.remove(); } catch (e) { /* ignore */ } this.wvCtl = null; }
    this.wvPlayBtn = null;
    this.wvMuteBtn = null;
    this.wvVolSlider = null;
    this.wvVolLabel = null;
  }

  async syncWebviewState() {
    if (!this.webviewEl || !this.wvPlayBtn) return;
    this._wvTick = (this._wvTick || 0) + 1;
    // 页面重载/SPA 重渲染后快捷键会丢，定期补装（每 5 次轮询）
    if (this._wvTick % 5 === 1) this.installWebviewKeys();
    const raw = await this.webviewExec(`(() => { ${this.webviewPickVideo()} if (!v) return ''; return JSON.stringify({ p: v.paused, m: v.muted, vol: v.volume, t: v.currentTime, d: v.duration, uv: (typeof window.__vnsUserVol === 'number' ? window.__vnsUserVol : -1) }); })()`);
    if (!raw) return;
    let st = null;
    try { st = JSON.parse(raw); } catch (e) { return; }
    if (!st) return;
    if (this.wvPlayBtn) setCtlIcon(this.wvPlayBtn, st.p ? "pause" : "play");
    if (this.wvMuteBtn) setCtlIcon(this.wvMuteBtn, (st.m || !st.vol) ? "volume-x" : "volume-2");
    const vol = Number(st.vol);
    if (this.wvVolSlider && !this.wvVolSlider.root.matches(":active")) {
      this.wvVolSlider.setValue((Number.isFinite(vol) ? vol : 0) * 100);
    }
    // 用户是在页面里用 ↑↓ 调的音量：同步回设置，下次自动套用
    if (typeof st.uv === "number" && st.uv >= 0 && Math.abs(Number(this.plugin.settings.wvVolume) - st.uv) > 0.02) {
      this.plugin.settings.wvVolume = st.uv;
      clearTimeout(this._wvVolSaveT);
      this._wvVolSaveT = setTimeout(() => { this.plugin.saveSettings().catch(() => {}); }, 900);
    }
    // 换了个视频（时间归零）时把用户设定过的音量补回去
    if (typeof st.t === "number" && typeof this._wvLastT === "number" && st.t < 0.8 && this._wvLastT > 3) {
      this.applySavedVolume();
    }
    if (typeof st.t === "number" && st.t >= 0) { this.lastKnownTime = st.t; this._wvLastT = st.t; }
  }

  async webviewTogglePlay() {
    const r = await this.webviewExec(`(() => { ${this.webviewPickVideo()} if (!v) return 'novideo'; if (!v.paused) { v.pause(); return 'paused'; } v.muted = false; v.play().catch(() => {}); return 'played'; })()`);
    if (r === "paused") {
      // 有些页面会在暂停后自己续播，再补一次
      setTimeout(() => this.webviewExec(`(() => { ${this.webviewPickVideo()} if (v && !v.paused) v.pause(); return 1; })()`), 400);
    }
    setTimeout(() => this.syncWebviewState(), 200);
  }

  async webviewToggleMute() {
    await this.webviewExec(`(() => { ${this.webviewPickVideo()} if (v) { v.muted = !v.muted; if (!v.muted && v.volume === 0) v.volume = 0.8; } return 1; })()`);
    setTimeout(() => this.syncWebviewState(), 150);
  }

  /** 把用户上次设定的音量补到当前视频上（音量为 0 视为静音） */
  async applySavedVolume() {
    const want = Math.min(1, Math.max(0, Number(this.plugin.settings.wvVolume)));
    await this.webviewExec(`(() => { ${this.webviewPickVideo()} if (v) { v.volume = ${Number.isFinite(want) ? want : 1}; if (v.volume > 0) v.muted = false; } return 1; })()`);
  }

  async webviewSetVolume(vol) {
    const v = Math.min(1, Math.max(0, Number(vol) || 0));
    await this.webviewExec(`(() => { ${this.webviewPickVideo()} if (v) { v.volume = ${v}; v.muted = ${v <= 0 ? "true" : "false"}; } return 1; })()`);
    this.plugin.settings.wvVolume = v;
    this.syncVolTrack(this.wvVolSlider, v);
    if (this.wvVolLabel) this.wvVolLabel.setText(`${Math.round(v * 100)}%`);
    clearTimeout(this._wvVolSaveT);
    this._wvVolSaveT = setTimeout(() => { try { this.plugin.saveSettings(); } catch (e) { /* ignore */ } }, 800);
    setTimeout(() => this.syncWebviewState(), 120);
  }

  /**
   * 倍速：内嵌页面里的播放器（百度 HLS / 抖音 MSE）都认 <video>.playbackRate，
   * 直接改 guest 里那个元素就行，不用把流搬进插件自己的播放器。
   */
  applyWvRate(next) {
    const r = Math.min(4, Math.max(0.25, Number(next) || 1));
    this.wvRate = r;
    if (this.wvRateBtn) this.wvRateBtn.setText(`${r.toFixed(r % 1 === 0 ? 1 : 2)}x`);
    this.webviewExec(`(() => { ${this.webviewPickVideo()} if (v) v.playbackRate = ${r}; return 1; })()`);
    // 百度网盘这类页面会把 playbackRate 钉死在 1（自己的 ratechange 立刻重置，反打也压不住），
    // 所以回读一次：没生效就把按钮改回实际值并说明，别让按钮骗人
    clearTimeout(this._wvRateCheck);
    this._wvRateCheck = setTimeout(async () => {
      const raw = await this.webviewExec(`(() => { ${this.webviewPickVideo()} return v ? String(v.playbackRate) : ''; })()`);
      const real = Number(raw);
      if (!Number.isFinite(real) || Math.abs(real - r) < 0.01) return;
      this.wvRate = real;
      if (this.wvRateBtn) this.wvRateBtn.setText(`${real.toFixed(real % 1 === 0 ? 1 : 2)}x`);
      this.plugin.settings.playRate = real;
      new Notice("这个页面的播放器锁死了倍速，改不动（百度网盘就是这样）");
    }, 700);
  }

  cycleWvRate() {
    const rates = [1, 1.25, 1.5, 2, 0.75];
    const cur = Number(this.wvRate) || 1;
    const idx = rates.findIndex((r) => Math.abs(r - cur) < 0.01);
    this.applyWvRate(rates[(idx + 1) % rates.length]);
    this.plugin.settings.playRate = this.wvRate;
    try { this.plugin.saveSettings(); } catch (e) { /* ignore */ }
  }

  mountIframe(src) {
    if (!src) return;
    this.iframeEl = this.stage.createEl("iframe", {
      attr: { src, allow: "autoplay; fullscreen; picture-in-picture", allowfullscreen: "true", referrerpolicy: "no-referrer" },
    });
    this.startTick(500);
    this.updateClock();
  }

  /** 原生播放器：视频 + 可选独立音轨（DASH）+ 自绘控制条 */
  /** 网盘 HLS：hls.js 接管 <video>（切播放源/关播放器时记得 destroy，否则分片请求不会停） */
  async attachHls(src) {
    try {
      const Hls = await this.plugin.ensureHlsJs();
      if (!this.videoEl) return;
      this.destroyHls();
      const hls = new Hls({ enableWorker: false, maxBufferLength: 30, backBufferLength: 60 });
      this.hls = hls;
      hls.on(Hls.Events.ERROR, (ev, data) => {
        if (!data || !data.fatal) return;
        console.debug("[vns] HLS 致命错误", data.type, data.details);
        this.destroyHls();
        if (this.playerMsg) { this.playerMsg.removeClass("is-hidden"); this.playerMsg.setText("网盘播放中断：地址过期，重新打开这个链接会重新取流"); }
        this.setStatus("网盘播放中断（地址过期）");
      });
      hls.loadSource(src);
      hls.attachMedia(this.videoEl);
    } catch (e) {
      // 只是退路：内核自己就能放 HLS 的时候不该打扰用户
      console.debug("[vns] hls.js 不可用：", (e && e.message) || e);
      this.setStatus("网盘直连播放（本机内核）");
    }
  }

  destroyHls() {
    if (this.hls) { try { this.hls.destroy(); } catch (e) { /* ignore */ } this.hls = null; }
  }

  mountNativePlayer(videoSrc, opts) {
    opts = opts || {};
    this.destroyPlayerChrome();
    // 重挂（换直链/换画质）时清掉上一份播放器 DOM，避免叠层
    if (this.stage) this.stage.empty();

    const wrap = this.stage.createDiv({ cls: "vns-player" });

    this.videoEl = wrap.createEl("video", { cls: "vns-video", attr: { playsinline: "true", preload: "metadata" } });
    // 走本机代理的跨域资源要带 crossorigin，否则 drawImage 后 canvas 被污染、截帧必失败。
    // 不能无条件加：直连 CDN 时若对方不给 ACAO，加了这个视频本身就加载不出来。
    if (/^https?:\/\/(127\.0\.0\.1|localhost)[:/]/i.test(String(videoSrc))) this.videoEl.crossOrigin = "anonymous";
    this.videoEl.src = videoSrc;
    // 记下当前播放地址：画面笔记要用它当 ffmpeg 的输入（本地文件/本机代理/HLS 都能读）
    if (this.link) this.link.playSrc = videoSrc;
    // 网盘直连：新版内核（Chromium 120+）自带 HLS，直接能把 m3u8 喂给 <video>；
    // 老内核报了错再退到 hls.js（MSE），避免重复解码
    if (opts.hls) {
      this._hlsFallbackTried = false;
      this.videoEl.addEventListener("error", () => {
        if (this._hlsFallbackTried) return;
        this._hlsFallbackTried = true;
        try { this.videoEl.removeAttribute("src"); this.videoEl.load(); } catch (e) { /* ignore */ }
        this.attachHls(videoSrc);
      }, { once: true });
    }
    if (opts.poster) this.videoEl.setAttribute("poster", opts.poster);
    this._nativeOpts = opts;
    if (opts.title) this.videoEl.title = opts.title;

    // DASH 音轨单独播放，与视频同步
    if (opts.audioSrc) {
      this.audioEl = wrap.createEl("audio", { cls: "vns-audio", attr: { preload: "auto" } });
      this.audioEl.src = opts.audioSrc;
    }

    // 中央加载/重试提示
    this.playerMsg = wrap.createDiv({ cls: "vns-player-msg is-hidden" });

    // ---- 控制条 ----
    const bar = wrap.createDiv({ cls: "vns-ctl" });

    // 进度条
    const progRow = bar.createDiv({ cls: "vns-ctl-progress" });
    this.progFill = progRow.createDiv({ cls: "vns-ctl-progress-fill" });
    this.progBuf = progRow.createDiv({ cls: "vns-ctl-progress-buffer" });
    this.progTrack = progRow;

    // 按钮行
    const row = bar.createDiv({ cls: "vns-ctl-row" });
    const mkBtn = (parent, cls, label, title, fn) => {
      const b = parent.createEl("button", { cls: `vns-ctl-btn ${cls || ""}`, text: label });
      if (title) b.title = title;
      b.addEventListener("click", (ev) => { ev.preventDefault(); fn(); });
      return b;
    };

    this.playBtn = mkBtn(row, "vns-ctl-play", "", "播放 / 暂停", () => this.togglePlay());
    setCtlIcon(this.playBtn, "play");
    this.ctlTime = row.createSpan({ cls: "vns-ctl-time", text: "0:00 / 0:00" });
    row.createDiv({ cls: "vns-ctl-spacer" });

    // 倍速
    this.rateBtn = mkBtn(row, "vns-ctl-rate", "1.0x", "播放速度", () => this.cycleRate());
    // 截帧入笔记（图表/公式/画面靠文字记不下来）
    this.frameBtn = mkBtn(row, "vns-ctl-frame", "", "截取当前帧写入笔记", () => this.captureFrame());
    setCtlIcon(this.frameBtn, "camera");
    // 画质
    if (opts.qualities && opts.qualities.length) {
      this.qualityBtn = mkBtn(row, "vns-ctl-quality", biliQualityLabel(opts.currentQn) || "画质", "切换画质", () => this.showQualityMenu(opts.qualities, opts.currentQn));
    }
    // 附加按钮（如抖音「原页」）
    if (opts.extraButtons && opts.extraButtons.length) {
      for (const eb of opts.extraButtons) {
        if (!eb || !eb.label || typeof eb.fn !== "function") continue;
        mkBtn(row, "vns-ctl-extra", eb.label, eb.title || "", eb.fn);
      }
    }
    // 音量
    const volWrap = row.createDiv({ cls: "vns-ctl-vol" });
    this.muteBtn = mkBtn(volWrap, "vns-ctl-mute", "", "静音", () => this.toggleMute());
    setCtlIcon(this.muteBtn, "volume-2");
    this.volSlider = this.makeVolTrack(volWrap, (pct) => this.setVolume(pct / 100));
    this.syncVolTrack(this.volSlider, 1);
    // 全屏
    this.fsBtn = mkBtn(row, "vns-ctl-fs", "", "全屏", () => this.toggleFullscreen(wrap));
    setCtlIcon(this.fsBtn, "maximize");

    // ---- 交互 ----
    this.videoEl.addEventListener("loadedmetadata", () => {
      if (opts.startAt > 0) this.seek(opts.startAt);
      else this.restoreProgress();
      if (this.plugin.settings.playRate && Math.abs(this.plugin.settings.playRate - 1) > 0.01) {
        this.applyRate(this.plugin.settings.playRate);
      }
      this.updateClock();
      this.setStatus("就绪");
    });
    this.videoEl.addEventListener("error", () => {
      if (this.link && this.link.kind === "douyin" && this.douyinUrls) {
        if (this.retryDouyinUrl()) { this.setStatus("换一条直链重试…"); return; }
        if (!this._douyinReResolved) {
          this._douyinReResolved = true;
          new Notice("抖音直链失效，正在重新解析…", 4000);
          this.setStatus("直链失效，重新解析…");
          this.loadDouyinNative(this.link, this.lastKnownTime || 0);
          return;
        }
        new Notice("抖音直链还是取不到：稍后再试，或直接到浏览器观看", 6000);
        this.setStatus("直链失效");
      }
      if (this.link && this.link.kind === "bilibili") {
        try {
          nodeFs.writeFileSync(
            nodePath.join(nodeOs.tmpdir(), "vns-bili-media.json"),
            JSON.stringify({
              at: new Date().toISOString(),
              version: this.plugin.manifest.version,
              srcHost: (() => { try { return new URL(this.videoEl && this.videoEl.src || videoSrc).hostname; } catch (e) { return ""; } })(),
              refererOk: !!this.plugin._biliRefererOk,
              refererWhere: this.plugin._biliRefererWhere || "",
              mode: (this.biliStream && (this.biliStream.mode || "dash")) || "",
              code: this.videoEl && this.videoEl.error ? this.videoEl.error.code : 0,
            }, null, 2),
          );
        } catch (e2) { /* ignore */ }
      }
      this.showPlayerMsg("视频加载失败（直链可能已过期），点此重试", () => {
        if (this.link && this.link.kind === "bilibili") this.loadBilibili(this.link, this.currentTime());
        else this.mountNativePlayer(videoSrc, opts);
      });
      this.setStatus("加载失败");
      if (this.link && this.link.kind === "bilibili" && this.biliStream) {
        // 直链过期 → 回退 iframe
        new Notice("B站 直链已过期，已回退内嵌播放器", 6000);
        this.mountIframe(embedFor(this.link, this.currentTime()));
      }
    });
    this.videoEl.addEventListener("play", () => { setCtlIcon(this.playBtn, "pause"); this.setStatus("播放中"); this.syncAudio(); this.popCtlBtn(this.playBtn); });
    this.videoEl.addEventListener("pause", () => { setCtlIcon(this.playBtn, "play"); this.setStatus("已暂停"); this.syncAudio(); this.popCtlBtn(this.playBtn); });
    this.videoEl.addEventListener("durationchange", () => this.updateClock());
    this.videoEl.addEventListener("timeupdate", () => this.renderProgress());
    this.videoEl.addEventListener("progress", () => this.renderProgress());
    this.videoEl.addEventListener("click", () => this.togglePlay());
    this.videoEl.addEventListener("dblclick", () => this.toggleFullscreen(wrap));

    // 进度条点击/拖拽
    let dragging = false;
    const seekFromEvent = (ev) => {
      const rect = this.progTrack.getBoundingClientRect();
      const ratio = Math.min(1, Math.max(0, (ev.clientX - rect.left) / rect.width));
      if (isFinite(this.videoEl.duration)) this.seek(ratio * this.videoEl.duration);
    };
    this.progTrack.addEventListener("mousedown", (ev) => { dragging = true; seekFromEvent(ev); });
    window.addEventListener("mousemove", (ev) => { if (dragging) seekFromEvent(ev); });
    window.addEventListener("mouseup", () => { dragging = false; });
    // 键盘可达：进度条本质是 slider，Tab 能聚焦，左右键 ±5s、Home/End 跳首尾
    this.progTrack.tabIndex = 0;
    this.progTrack.setAttribute("role", "slider");
    this.progTrack.setAttribute("aria-label", "播放进度");
    this.progTrack.setAttribute("aria-valuemin", "0");
    this.progTrack.addEventListener("keydown", (ev) => {
      const d = ev.key === "ArrowRight" ? 5 : ev.key === "ArrowLeft" ? -5 : 0;
      if (d) { ev.preventDefault(); this.seek(Math.max(0, this.currentTime() + d)); return; }
      if (ev.key === "Home") { ev.preventDefault(); this.seek(0); }
      if (ev.key === "End" && isFinite(this.videoEl.duration)) { ev.preventDefault(); this.seek(this.videoEl.duration - 0.5); }
    });

    // 控制条自动隐藏：光标静止 1.5s 或移出播放区就收起（CSS: .vns-ui-idle）
    // 指针停在控制条上时不收——否则想点按钮得先晃一下鼠标。
    let idleTimer = null;
    let overBar = false;
    const hideUi = () => { clearTimeout(idleTimer); wrap.addClass("vns-ui-idle"); };
    const wakeUi = () => {
      wrap.removeClass("vns-ui-idle");
      clearTimeout(idleTimer);
      idleTimer = setTimeout(() => { if (!overBar && !dragging) hideUi(); }, 1500);
    };
    const docUi = wrap.ownerDocument || document;
    const inWrap = (ev) => {
      const r = wrap.getBoundingClientRect();
      if (!r.width || !r.height) return true; // 容器还没布局时不要判成「在外面」
      return ev.clientX >= r.left && ev.clientX <= r.right && ev.clientY >= r.top && ev.clientY <= r.bottom;
    };
    const onDocMoveUi = (ev) => {
      if (!wrap.isConnected) { docUi.removeEventListener("mousemove", onDocMoveUi, true); return; }
      if (!inWrap(ev)) {
        if (!wrap.classList.contains("vns-ui-idle")) hideUi();
        return;
      }
      if (bar.contains(ev.target)) return;
      wakeUi();
    };
    docUi.addEventListener("mousemove", onDocMoveUi, true);
    wrap.addEventListener("mousedown", wakeUi);
    bar.addEventListener("mouseenter", () => { overBar = true; wrap.removeClass("vns-ui-idle"); clearTimeout(idleTimer); });
    bar.addEventListener("mouseleave", () => { overBar = false; wakeUi(); });
    this.videoEl.addEventListener("play", wakeUi);
    this.videoEl.addEventListener("pause", wakeUi);
    this.videoEl.addEventListener("ended", wakeUi);
    this.videoEl.addEventListener("seeking", wakeUi);
    wakeUi(); // 打开时先显示，静止 1.5s 后自己收

    // 键盘快捷键（仅当焦点在播放器内）
    this.videoEl.tabIndex = 0;
    this.videoEl.addEventListener("keydown", (ev) => {
      if (ev.key === " ") { ev.preventDefault(); this.togglePlay(); }
      else if (ev.key === "ArrowRight") { ev.preventDefault(); this.seek(this.currentTime() + 5); }
      else if (ev.key === "ArrowLeft") { ev.preventDefault(); this.seek(this.currentTime() - 5); }
      else if (ev.key === "ArrowUp") { ev.preventDefault(); this.setVolume(this.volumeNow() + 0.05); }
      else if (ev.key === "ArrowDown") { ev.preventDefault(); this.setVolume(this.volumeNow() - 0.05); }
      else if (ev.key === "m" || ev.key === "M") { ev.preventDefault(); this.toggleMute(); }
      else if (ev.key === "k" || ev.key === "K") { ev.preventDefault(); this.togglePlay(); }
      else if (ev.key === "f") { this.toggleFullscreen(wrap); }
    });

    const v0 = (this.link && this.link.kind === "douyin" && typeof this.plugin.settings.wvVolume === "number")
      ? this.plugin.settings.wvVolume : 1;
    this.volSlider.value = String(Math.round(v0 * 100));
    this.setVolume(v0);
    if (opts.autoplay) { this.videoEl.play().catch(() => {}); }
    this.timer = setInterval(() => this.tick(), 500);
    this.renderProgress();
    this.updateClock();
  }

  destroyPlayerChrome() {
    // PDF 还在渲染就切走/关掉：取消任务，否则会继续往已移除的 canvas 上画
    if (this._pdfState) {
      try { if (this._pdfState.renderTask) this._pdfState.renderTask.cancel(); } catch (e) { /* 已结束 */ }
      this._pdfState.renderTask = null;
      this._pdfState.drawToken = (this._pdfState.drawToken || 0) + 1;   // 让在途 draw 自行退出
      this._pdfState = null;
    }
    if (this._pdfResize) { try { window.removeEventListener("resize", this._pdfResize); } catch (e) {} this._pdfResize = null; }
    if (this._pdfSelCleanup) { try { this._pdfSelCleanup(); } catch (e) {} this._pdfSelCleanup = null; }
    if (this.timer) { clearInterval(this.timer); this.timer = null; }
    if (this.videoEl) { try { this.videoEl.pause(); } catch (e) { /* ignore */ } }
    if (this.audioEl) { try { this.audioEl.pause(); } catch (e) { /* ignore */ } }
    if (this.qualityMenu) { this.qualityMenu.remove(); this.qualityMenu = null; }
    if (this._progTimer) { clearInterval(this._progTimer); this._progTimer = 0; }
    this._prog = null;
  }

  showPlayerMsg(text, onClick) {
    if (!this.playerMsg) return;
    this.playerMsg.setText(text);
    this.playerMsg.removeClass("is-hidden");
    // 提示条本身是按钮：Enter / 空格触发同一个动作，鼠标点哪里都算
    this.playerMsg.setAttribute("role", "button");
    this.playerMsg.tabIndex = 0;
    this.playerMsg.setAttribute("aria-label", text);
    this.playerMsg.onclick = () => { this.playerMsg.addClass("is-hidden"); if (onClick) onClick(); };
    this.playerMsg.onkeydown = (ev) => {
      if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); this.playerMsg.click(); }
    };
  }

  togglePlay() {
    if (this.webviewEl) { this.webviewTogglePlay(); return; }
    if (!this.videoEl) return;
    const willPlay = this.videoEl.paused;
    if (willPlay) this.videoEl.play().catch((e) => this.showPlayerMsg(`播放失败：${e.message}`));
    else this.videoEl.pause();
    this.pulsePlayIcon(willPlay);
  }

  /** 中央播放/暂停脉冲反馈图标（600ms 自动消失） */
  pulsePlayIcon(willPlay) {
    if (!this.stage) return;
    const el = this.stage.createDiv({ cls: "vns-pulse-icon" });
    setCtlIcon(el, willPlay ? "play" : "pause");
    setTimeout(() => { try { el.remove(); } catch (e) { /* ignore */ } }, 650);
  }

  /** 控制条按钮点击弹跳反馈 */
  popCtlBtn(btn) {
    if (!btn || !btn.addClass) return;
    btn.addClass("is-pop");
    setTimeout(() => { try { btn.removeClass("is-pop"); } catch (e) { /* ignore */ } }, 280);
  }

  syncAudio() {
    if (!this.audioEl || !this.videoEl) return;
    if (Math.abs((this.audioEl.currentTime || 0) - (this.videoEl.currentTime || 0)) > 0.3) {
      this.audioEl.currentTime = this.videoEl.currentTime || 0;
    }
    if (this.videoEl.paused) this.audioEl.pause();
    else this.audioEl.play().catch(() => {});
  }

  toggleMute() {
    if (!this.videoEl) return;
    const muted = !this.videoEl.muted;
    this.videoEl.muted = muted;
    if (this.audioEl) this.audioEl.muted = muted;
    setCtlIcon(this.muteBtn, muted ? "volume-x" : "volume-2");
  }

  setVolume(v) {
    const vol = Math.min(1, Math.max(0, v));
    if (this.videoEl) this.videoEl.volume = vol;
    if (this.audioEl) this.audioEl.volume = vol;
    this.syncVolTrack(this.volSlider, vol);
    if (this.muteBtn && this.videoEl) setCtlIcon(this.muteBtn, this.videoEl.muted ? "volume-x" : "volume-2");
    if (this.link && this.link.kind === "douyin") {
      this.plugin.settings.wvVolume = vol;
      clearTimeout(this._volSaveT);
      this._volSaveT = setTimeout(() => this.plugin.saveSettings().catch(() => {}), 800);
    }
  }

  applyRate(next) {
    if (this.videoEl) this.videoEl.playbackRate = next;
    if (this.audioEl) this.audioEl.playbackRate = next;
    if (this.rateBtn) this.rateBtn.setText(`${next.toFixed(next % 1 === 0 ? 1 : 2)}x`);
  }

  cycleRate() {
    const rates = [1, 1.25, 1.5, 2, 0.75];
    const cur = this.videoEl ? this.videoEl.playbackRate : 1;
    const idx = rates.findIndex((r) => Math.abs(r - cur) < 0.01);
    const next = rates[(idx + 1) % rates.length];
    this.applyRate(next);
    // 倍速是跨视频的偏好，记住它
    this.plugin.settings.playRate = next;
    this.plugin.saveSettings().catch(() => {});
  }

  /** 上次看到哪：同一个视频重开时提示续播（不自动跳，避免误以为卡住） */
  restoreProgress() {
    const rec = this.plugin.readProgress(this.link);
    if (!rec || !(rec.t > 5)) return;
    const dur = this.videoEl.duration;
    if (isFinite(dur) && rec.t > dur - 8) return;   // 已经看到结尾就别再跳
    this.seek(rec.t);
    new Notice(`从上次位置继续：${fmtTime(rec.t)}`, 3500);
  }

  /** 每 5 秒记一次播放位置，避免 timeupdate 把磁盘写爆 */
  saveProgressThrottled() {
    const now = Date.now();
    if (this._lastProgressAt && now - this._lastProgressAt < 5000) return;
    this._lastProgressAt = now;
    if (!this.videoEl || this.videoEl.paused) return;
    this.plugin.saveProgress(this.link, this.videoEl.currentTime, this.videoEl.duration);
  }

  toggleFullscreen(el) {
    const target = el || this.stage;
    if (document.fullscreenElement) document.exitFullscreen();
    else target.requestFullscreen && target.requestFullscreen();
  }

  showQualityMenu(qualities, currentQn) {
    this.hideQualityMenu();
    const menu = createDiv({ cls: "vns-quality-menu menu" });
    for (const q of qualities) {
      const item = menu.createDiv({
        cls: `vns-quality-item menu-item ${q.qn === currentQn ? "is-current" : ""} ${q.available === false ? "is-locked" : ""}`,
        text: q.available === false ? `${q.label} （需登录/会员）` : q.label,
      });
      item.addEventListener("click", () => {
        if (q.available === false) { new Notice(`「${q.label}」需要登录对应账号或更高权限`, 5000); return; }
        this.switchBiliQuality(q.qn);
      });
      menu.appendChild(item);
    }
    this.qualityMenu = menu;
    document.body.appendChild(menu);
    const rect = this.qualityBtn.getBoundingClientRect();
    const mw = menu.offsetWidth;
    const vw = document.documentElement.clientWidth || window.innerWidth;
    const left = Math.max(8, Math.min(rect.left, vw - mw - 8));
    menu.style.left = `${left}px`;
    menu.style.top = `${Math.max(8, rect.top - menu.offsetHeight - 8)}px`;
  }

  hideQualityMenu() {
    if (this.qualityMenu) { this.qualityMenu.remove(); this.qualityMenu = null; }
  }

  /* ---------- 生成进度：状态行里显示「阶段 + 进度条 + 已用时」 ---------- */
  beginProgress(title) {
    this._prog = { title: title || "生成笔记", stage: "准备中", done: 0, total: 0, start: Date.now() };
    if (!this._progTimer) this._progTimer = setInterval(() => this.paintProgress(), 500);
    // 秒表每半秒变一次：别让读屏跟着念，结束后恢复
    if (this.statusEl) this.statusEl.setAttribute("aria-live", "off");
    this.paintProgress();
  }

  updateProgress(ev) {
    if (!ev) return;
    if (!this._prog) this.beginProgress("生成笔记");
    if (ev.stage) this._prog.stage = ev.stage;
    if (typeof ev.done === "number") this._prog.done = ev.done;
    if (typeof ev.total === "number") this._prog.total = ev.total;
    this.paintProgress();
  }

  paintProgress() {
    if (!this._prog || !this.statusEl) return;
    const p = this._prog;
    if (!this._progText || !this._progText.isConnected) {
      this.statusEl.empty();
      this._progText = this.statusEl.createSpan({ cls: "vns-prog-text" });
      this._progBar = this.statusEl.createDiv({ cls: "vns-prog" });
      this._progFill = this._progBar.createDiv({ cls: "vns-prog-fill" });
    }
    const secs = Math.floor((Date.now() - p.start) / 1000);
    const parts = [p.title, p.stage];
    if (p.total > 0) parts.push(`${Math.min(p.done, p.total)}/${p.total}`);
    parts.push(`已用 ${fmtTime(secs)}`);
    this._progText.setText(parts.join(" · "));
    this.statusEl.removeClass("is-empty");
    this.statusEl.setAttribute("aria-busy", "true");
    if (p.total > 0) {
      const pct = Math.max(0, Math.min(100, (p.done / p.total) * 100));
      this._progBar.removeClass("is-indeterminate");
      this._progFill.style.transform = `scaleX(${(pct / 100).toFixed(4)})`;
      this._progBar.setAttribute("role", "progressbar");
      this._progBar.setAttribute("aria-valuemin", "0");
      this._progBar.setAttribute("aria-valuemax", "100");
      this._progBar.setAttribute("aria-valuenow", String(Math.round(pct)));
    } else {
      this._progBar.addClass("is-indeterminate");
      this._progFill.style.transform = "";
      this._progBar.setAttribute("role", "progressbar");
      this._progBar.removeAttribute("aria-valuenow");
    }
  }

  endProgress(text) {
    if (this._progTimer) { clearInterval(this._progTimer); this._progTimer = 0; }
    this._prog = null;
    this._progText = null; this._progBar = null; this._progFill = null;
    if (this.statusEl) {
      this.statusEl.empty();
      this.statusEl.removeAttribute("aria-live");
      this.statusEl.setAttribute("aria-busy", "false");
    }
    this.setStatus(text || "");
  }

  renderProgress() {
    if (!this.videoEl || !this.progFill) return;
    const dur = this.videoEl.duration || this.link && this.link.duration || 0;
    const cur = this.videoEl.currentTime || 0;
    const pct = dur > 0 ? Math.min(100, (cur / dur) * 100) : 0;
    this.progFill.style.width = `${pct}%`;
    if (this.progTrack) {
      this.progTrack.setAttribute("aria-valuenow", String(Math.round(pct)));
      this.progTrack.setAttribute("aria-valuetext", `${fmtTime(cur)} / ${fmtTime(dur)}`);
    }
    try {
      if (this.videoEl.buffered && this.videoEl.buffered.length) {
        const bufEnd = this.videoEl.buffered.end(this.videoEl.buffered.length - 1);
        this.progBuf.style.width = dur > 0 ? `${Math.min(100, (bufEnd / dur) * 100)}%` : "0%";
      }
    } catch (e) { /* ignore */ }
    if (this.ctlTime) {
      this.ctlTime.setText(`${fmtTime(cur)} / ${dur && !isNaN(dur) ? fmtTime(dur) : "0:00"}`);
    }
  }

  seek(sec) {
    const s = Math.max(0, sec || 0);
    if (!this.link) return;
    this.lastKnownTime = s;
    if (this.videoEl) {
      try {
        this.videoEl.currentTime = s;
        if (this.audioEl) this.audioEl.currentTime = s;
        this.videoEl.play().catch(() => {});
      } catch (e) { /* ignore */ }
      this.updateClock();
      this.renderProgress();
      return;
    }
    if (this.iframeEl) {
      if (this.link.kind === "youtube") {
        this.iframeEl.contentWindow.postMessage(
          JSON.stringify({ event: "command", func: "seekTo", args: [s, true] }), "*");
      } else if (this.link.kind === "bilibili") {
        this.iframeEl.src = embedFor(this.link, s);
      }
      return;
    }
    if (this.webviewEl) this.webviewSeek(s);
  }

  tick() {
    if (this.videoEl) {
      this.lastKnownTime = this.videoEl.currentTime || 0;
      if (this.audioEl && !this.videoEl.paused) this.syncAudio();
      this.followTranscript(this.lastKnownTime);
      this.saveProgressThrottled();
    } else if (this.iframeEl && this.link && this.link.kind === "youtube") {
      try {
        this.iframeEl.contentWindow.postMessage(
          JSON.stringify({ event: "command", func: "getCurrentTime", args: [] }), "*");
      } catch (e) { /* 跨域忽略 */ }
    } else if (this.webviewEl) {
      this.webviewExec("(() => { const vids = Array.from(document.querySelectorAll('video')).filter((x) => x.videoWidth > 0 && x.videoHeight > 0).sort((a, b) => (b.videoWidth * b.videoHeight) - (a.videoWidth * a.videoHeight)); const v = vids[0] || document.querySelector('video'); return v ? JSON.stringify({ t: v.currentTime, w: v.videoWidth, h: v.videoHeight }) : ''; })()")
        .then((raw) => {
          let st = null;
          try { st = raw ? JSON.parse(raw) : null; } catch (e) { /* 兼容旧返回 */ }
          if (st && typeof st === "object") {
            if (typeof st.t === "number" && st.t >= 0) this.lastKnownTime = st.t;
          } else if (typeof raw === "number" && raw >= 0) {
            this.lastKnownTime = raw;
          }
        })
        .catch(() => {});
    } else if (this.iframeEl) {
      this.lastKnownTime += 0.5;
    }
    this.updateClock();
  }

  updateClock() {
    // 底部状态栏已移除；此方法保留为空，兼容内部调用点
  }

  currentTime() {
    if (this.videoEl) return this.videoEl.currentTime || 0;
    return this.lastKnownTime || 0;
  }

  /** 播放器时长（webview / iframe 场景也可用） */
  currentDuration() {
    if (this.videoEl && isFinite(this.videoEl.duration)) return this.videoEl.duration || 0;
    return (this.link && this.link.duration) || 0;
  }

  async captureTimestamp() {
    if (!this.link) { new Notice("先加载一个视频"); return; }
    const t = await this.plugin.askTime(this.currentTime(), this.currentDuration());
    if (t === null) return;
    const url = tsLink(this.link, t, "inapp");
    const line = `- [${fmtTime(t)}](${url}) `;
    await this.plugin.insertIntoActiveNote(line, this.link);
    this.plugin.recordHabit("timestamp");
    new Notice(`已插入时间戳 ${fmtTime(t)}`);
  }

  /**
   * 三种「生成笔记」共用的外壳：按钮禁用（顺手修掉连点两次跑两遍的旧 bug）+ 状态行进度。
   * run 收到 onProgress，把阶段推给状态行。
   */
  async _runNoteJob(title, run) {
    if (this._genRunning) return;
    this._genRunning = true;
    const btn = this.noteBtn;
    if (btn) btn.disabled = true;
    this.beginProgress(title);
    try {
      const file = await run((ev) => this.updateProgress(ev));
      if (file && file.path) this.notePath = file.path;
      this.endProgress(file && file.path ? `已生成笔记：${file.path}` : "没有生成笔记（链接无效或内容为空）");
    } catch (e) {
      const msg = (e && e.message) || String(e);
      this.endProgress(`${title}失败：${msg}`);
      new Notice(`${title}失败：${msg}`, 10000);
    } finally {
      this._genRunning = false;
      if (btn) btn.disabled = false;
    }
  }

  /** 转录 / AI 笔记（默认那条路） */
  async runGenerateNote() {
    const url = this.link ? this.link.url : this.urlInput && this.urlInput.value;
    if (!url || !String(url).trim()) { new Notice("先加载一个视频，或粘贴一个链接", 5000); return; }
    return this._runNoteJob("生成笔记", (onProgress) =>
      this.plugin.generateNoteAuto(this.link, url, this, onProgress));
  }

  /** 画面笔记：没有音轨 / 转录失败的视频，用关键帧 + 视觉模型生成 */
  async runVisualNote() {
    if (!this.link) { new Notice("先加载一个视频", 5000); return; }
    return this._runNoteJob("画面笔记", (onProgress) =>
      this.plugin.generateVisualNote(this.link, { player: this, onProgress }));
  }

  /** 字幕转写：画面里烧着字幕的视频，逐帧抄字幕 → 伪逐字稿 → 笔记 */
  async runSubtitleNote() {
    if (!this.link) { new Notice("先加载一个视频", 5000); return; }
    return this._runNoteJob("字幕转写", (onProgress) =>
      this.plugin.generateSubtitleNote(this.link, { player: this, onProgress }));
  }

  /** 截当前帧存成库内图片，带时间戳写进绑定笔记（图表/公式/画面很难用文字记） */
  async captureFrame() {
    if (!this.link) { new Notice("先加载一个视频"); return; }
    if (!this.videoEl || !this.videoEl.videoWidth) { new Notice("只有原生播放器里的视频能截帧（B站原页/嵌入页不行）", 6000); return; }
    const t = this.currentTime();
    try {
      const canvas = document.createElement("canvas");
      canvas.width = this.videoEl.videoWidth;
      canvas.height = this.videoEl.videoHeight;
      canvas.getContext("2d").drawImage(this.videoEl, 0, 0, canvas.width, canvas.height);
      const dataUrl = canvas.toDataURL("image/png");
      const path = await this.plugin.saveFrameImage(this.link, t, dataUrl);
      const url = tsLink(this.link, t, "inapp");
      const line = `![[${path}]]\n- [${fmtTime(t)}](${url}) 截图`;
      await this.plugin.insertIntoActiveNote(line, this.link);
      this.plugin.recordHabit("frame");
      new Notice(`已插入截图 ${fmtTime(t)} → ${path}`, 5000);
    } catch (e) {
      new Notice(`截帧失败：${(e && e.message) || e}`, 8000);
    }
  }

  async generateCanvas() {
    const raw = this.link ? this.link.url : String(this.urlInput.value || "").trim();
    if (!raw) { new Notice("先加载视频或粘贴链接"); return; }
    this.setStatus("生成 Canvas…");
    try {
      const boundPath = this.notePath || (this.link && this.plugin.lookupNote(this.link.url));
      let file = boundPath ? this.app.vault.getAbstractFileByPath(normalizePath(boundPath)) : null;
      if (!(file instanceof TFile)) file = await this.plugin.importLink(raw, { player: this });
      if (!(file instanceof TFile)) throw new Error("没有可用于拆解的笔记");
      const markdown = await this.app.vault.read(file);
      const canvasPath = await this.plugin.makeCanvas(file.basename, markdown, this.plugin.settings.canvasFolder);
      await this.plugin.linkCanvasInNote(file, canvasPath);
      const canvasFile = this.app.vault.getAbstractFileByPath(normalizePath(canvasPath));
      if (canvasFile instanceof TFile) await this.app.workspace.getLeaf("tab").openFile(canvasFile);
      this.setStatus("Canvas 已生成");
    } catch (e) {
      this.setStatus("Canvas 生成失败");
      this.plugin.fail(e);
    }
  }

}

/* ============================ 设置页 ============================ */

/* ============================ 抖音收藏同步面板 ============================ */

class DouyinFavSyncModal extends Modal {
  constructor(app, plugin, opts) {
    super(app);
    this.plugin = plugin;
    this.opts = opts || {};
    this.stopped = false;
    this.wv = null;
  }

  onOpen() {
    this.titleEl.setText("同步抖音收藏");
    const wrap = this.contentEl.createDiv({ cls: "vns-fav-wrap" });
    this.statusEl = wrap.createDiv({ cls: "vns-fav-status", text: "正在打开抖音收藏页…", attr: { role: "status", "aria-live": "polite" } });
    this.hintEl = wrap.createDiv({ cls: "vns-fav-hint", text: "这个窗口用来读取你的收藏：如果没登录，直接在这里登录（扫码/账号），登录状态会保留，下次不用再登。" });
    const frame = wrap.createDiv({ cls: "vns-fav-frame" });
    this.wv = document.createElement("webview");
    this.wv.setAttribute("partition", DOUYIN_PARTITION);
    this.wv.setAttribute("src", "https://www.douyin.com/user/self?showTab=favorite_collection");
    this.wv.setAttribute("webpreferences", "backgroundThrottling=false");
    this.wv.className = "vns-webview";
    frame.appendChild(this.wv);
    const actions = wrap.createDiv({ cls: "vns-fav-actions" });
    this.folderSel = actions.createEl("select", { cls: "dropdown vns-fav-folder" });
    this.folderSel.createEl("option", { value: "", text: "全部收藏" });
    this.folderSel.onchange = () => {
      this.folderId = this.folderSel.value || "";
      const f = this.folders.find((x) => x.id === this.folderId);
      this.folderName = this.folderId ? ((f && f.name) || "收藏夹") : "";
    };
    this.foldBtn = actions.createEl("button", { text: "刷新分类" });
    this.foldBtn.onclick = () => { this.loadFolders().catch((e) => this.log(`❌ 读取分类失败：${e.message}`)); };
    this.startBtn = actions.createEl("button", { cls: "mod-cta", text: "开始同步" });
    this.startBtn.onclick = () => { if (this.busy) return; this.startBtn.disabled = true; this.run().catch((e) => {
      this.setStatus(`同步失败：${e.message}`);
      this.log(`❌ ${e.message}`);
    }).finally(() => { this.busy = false; if (this.startBtn) this.startBtn.disabled = false; }); };
    this.stopBtn = actions.createEl("button", { text: "停止" });
    this.stopBtn.onclick = () => { this.stopped = true; this.setStatus("已停止"); };
    this.openBtn = actions.createEl("button", { text: "打开收藏文件夹" });
    this.openBtn.onclick = () => {
      const dir = this.plugin.settings.favFolder || "";
      if (dir) this.plugin.app.workspace.openLinkText(dir, "", false);
      else new Notice("收藏笔记按分类放在库根目录（设置里可指定统一父目录）", 6000);
    };
    this.logEl = wrap.createDiv({ cls: "vns-fav-log" });

    this.folderId = this.opts.folderId || "";
    this.folderName = this.opts.folderName || "";
    if (this.opts.autoStart !== false) {
      this.startBtn.disabled = true;
      this.run().catch((e) => {
        this.setStatus(`同步失败：${e.message}`);
        this.log(`❌ ${e.message}`);
      }).finally(() => { this.busy = false; if (this.startBtn) this.startBtn.disabled = false; });
    } else {
      this.setStatus("选好分类后点「开始同步」（首次需在下方窗口登录抖音）");
    }
  }

  /** 读取收藏夹分类列表（切到「收藏夹」tab 读 DOM，再切回收藏页） */
  async loadFolders() {
    if (this.busy) { this.log("⏳ 正在同步，先停止再刷新分类"); return; }
    const p = this.plugin;
    this.foldBtn.disabled = true;
    try {
      this.setStatus("正在读取收藏夹分类…");
      const ok = await p.waitFavSigner(this.wv, 45000);
      if (!ok) { this.setStatus("没连上抖音：请先在下方窗口登录"); return; }
      // 停在收藏页读：loadDouyinFolders 会自己点「收藏夹」tab。
      // （直接导航到 showSubTab 深链很容易掉进抖音「验证码中间页」，那是之前分类一直读不到的主因）
      let list = await p.loadDouyinFolders(this.wv);
      if (!list || !list.length) {
        await new Promise((r) => setTimeout(r, 4000));
        list = await p.loadDouyinFolders(this.wv);
      }
      if (!list || !list.length) {
        this.setStatus("收藏夹没读到，换一种方式再试…");
        await this.navWv(this.wv, p.douyinFolderUrl(), 4000);
        list = await p.loadDouyinFolders(this.wv);
        await this.navWv(this.wv, "https://www.douyin.com/user/self?showTab=favorite_collection", 2500);
      }
      this.folders = Array.isArray(list) ? list : [];
      this.fillFolderSel();
      const hit = this.folders.find((f) => f.id === this.folderId);
      if (hit) this.folderName = hit.name || this.folderName;
      if (this.folders.length) {
        this.setStatus(`读到 ${this.folders.length} 个分类｜选分类后点「开始同步」`);
      } else {
        try { await p.probeDouyinFolders(this.wv, "sync-modal-empty"); } catch (e) { /* ignore */ }
        this.setStatus("没读到收藏夹分类｜诊断已写入 .vns/fav-folder-probe.json");
      }
      this.log(`📂 分类：${this.folders.map((f) => `${f.name}(${f.total})`).join(" / ") || "（无）"}`);
      await this.navWv(this.wv, "https://www.douyin.com/user/self?showTab=favorite_collection", 2500);
    } finally {
      this.foldBtn.disabled = false;
    }
  }

  fillFolderSel() {
    if (!this.folderSel) return;
    const keep = this.folderSel.value;
    this.folderSel.empty();
    this.folderSel.createEl("option", { value: "", text: "全部收藏" });
    for (const f of this.folders) {
      this.folderSel.createEl("option", { value: f.id, text: `${f.name || "收藏夹"}（${f.total}）` });
    }
    this.folderSel.value = keep || "";
  }

  navWv(wv, url, waitMs) {
    if (!wv) return;
    try {
      if (typeof wv.loadURL === "function") wv.loadURL(url);
      else wv.setAttribute("src", url);
    } catch (e) {
      try { wv.setAttribute("src", url); } catch (e2) { /* ignore */ }
    }
    return new Promise((r) => setTimeout(r, waitMs || 3000));
  }

  onClose() {
    this.stopped = true;
    if (this.plugin) this.plugin._favSyncing = false;
    try { if (this.wv) this.wv.remove(); } catch (e) { /* ignore */ }
    this.wv = null;
    this.contentEl.empty();
  }

  setStatus(text) { if (this.statusEl) this.statusEl.setText(text); }

  log(text) {
    if (!this.logEl) return;
    this.logEl.createDiv({ text });
    this.logEl.scrollTop = this.logEl.scrollHeight;
  }

  async run() {
    if (this.busy) return;
    this.busy = true;
    if (this.startBtn) this.startBtn.disabled = true;
    try {
      await this.runInner();
    } catch (e) {
      this.setStatus(`❌ 同步出错：${e.message}`);
      this.log(`❌ ${e.message}`);
    } finally {
      this.busy = false;
      this.plugin._favSyncing = false;
      if (this.startBtn) this.startBtn.disabled = false;
    }
  }

  async runInner() {
    const p = this.plugin;
    p._favSyncing = true;
    this.busy = true;
    const limit = Math.max(1, Math.min(200, parseInt(this.opts.limit || p.settings.favLimit, 10) || 20));
    const mode = this.opts.mode || (p.settings.favMode === "heavy" ? "heavy" : "light");
    const dmin = Math.max(1, Number(p.settings.favPageDelayMin) || 6);
    const dmax = Math.max(dmin, Number(p.settings.favPageDelayMax) || 12);

    this.setStatus("等待抖音页面就绪（首次可能需要在下方窗口登录）…");
    const ready = await p.waitFavSigner(this.wv, 60000);
    if (!ready) {
      this.setStatus("抖音页面没就绪：请在下方的窗口里登录一次，然后关闭本窗口重新点「同步抖音收藏」");
      return;
    }
    this.log("✅ 页面就绪，开始读取收藏列表");
    const index = await p.loadFavIndex();
    let cursor = 0;
    let imported = 0;
    let skipped = 0;
    let failed = 0;
    let pages = 0;
    let riskHits = 0;

    while (!this.stopped && imported < limit && pages < 40) {
      pages += 1;
      this.setStatus(`读取第 ${pages} 页…（新增 ${imported} / 跳过 ${skipped}）`);
      const need = Math.min(20, Math.max(1, limit - imported));
      const res = this.folderId
        ? await p.fetchDouyinFolderPage(this.wv, this.folderId, cursor, need)
        : await p.fetchDouyinFavPage(this.wv, cursor, need);
      if (!res || !res.ok) {
        if (res && res.blocked && riskHits < 2) {
          riskHits += 1;
          this.log(`⚠️ 被风控拦了（第 ${riskHits} 次），等 30 秒再试…`);
          await new Promise((r) => setTimeout(r, 30000));
          continue;
        }
        this.log(`❌ 第 ${pages} 页读取失败：${(res && (res.err || res.status)) || "未知错误"}`);
        if (res && res.err && /webSignUrl/.test(res.err)) {
          this.setStatus("页面还没登录或没加载完，请在上面的窗口登录后重试");
        }
        break;
      }
      const items = res.items || [];
      if (pages === 1 && res.total) this.log(`📚 ${this.folderId ? `「${this.folderName || "收藏夹"}」` : "收藏夹"}共 ${res.total} 条`);
      if (!items.length) {
        this.log("🈳 没有更多收藏了" + (pages === 1 ? "（如果确实有收藏，可能是没登录）" : ""));
        break;
      }
      for (const item of items) {
        if (this.stopped || imported >= limit) break;
        if (!item || !item.id) continue;
        if (index[item.id]) {
          const exists = p.app.vault.getAbstractFileByPath(index[item.id]);
          if (exists) { skipped += 1; continue; }
          delete index[item.id];
        }
        try {
          this.setStatus(`转换 ${imported + 1}/${limit}：${String(item.desc || item.id).replace(/\n/g, " ").slice(0, 30)}`);
          const path = await p.importFavItem(item, mode, {
            summarize: p.settings.autoSummarize,
            transcribe: mode === "heavy",
            subFolder: this.folderId ? (this.folderName || "") : "",
          });
          index[item.id] = path;
          await p.saveFavIndex(index);
          imported += 1;
          this.log(`✅ ${path}`);
        } catch (e) {
          failed += 1;
          this.log(`❌ ${item.id}：${e.message}`);
        }
      }
      if (!res.hasMore || !res.cursor) break;
      cursor = res.cursor;
      if (!this.stopped && imported < limit) {
        const wait = Math.round((dmin + Math.random() * (dmax - dmin)) * 1000);
        this.setStatus(`翻页前等待 ${Math.round(wait / 1000)} 秒（避免风控）…`);
        await new Promise((r) => setTimeout(r, wait));
      }
    }

    const parts = [`新增 ${imported} 篇`];
    if (skipped) parts.push(`跳过 ${skipped} 篇`);
    if (failed) parts.push(`失败 ${failed} 篇`);
    this.setStatus(`✅ 完成：${parts.join("，")}`);
    p._favSyncing = false;
    p.settings.favLastSync = Date.now();
    try { await p.saveSettings(); } catch (e) { /* ignore */ }
    if (imported) new Notice(`抖音收藏：新增 ${imported} 篇笔记`, 8000);
  }
}

/* ============================ 抖音收藏浏览（卡片墙选片） ============================ */

class DouyinFavGalleryModal extends Modal {
  constructor(app, plugin) {
    super(app);
    this.plugin = plugin;
    this.items = [];
    this.byId = new Map();
    this.selected = new Set();
    this.cursor = 0;
    this.hasMore = true;
    this.loading = false;
    this.busy = false;
    this.index = {};
    this.query = "";
    this.filter = "all";
    this.sort = "default";
    this.mode = plugin.settings.favMode === "heavy" ? "heavy" : "light";
    this.wv = null;
    this.fwv = null;
    this.fwvOk = false;
    this.folders = [];
    this.foldersLoading = false;
    this.source = "";
    this.sourceName = "全部收藏";
    this.ready = false;
    this.total = 0;
  }

  async onOpen() {
    this.picked = false;
    try { this.modalEl.addClass("vns-fav-modal"); } catch (e) { /* ignore */ }
    // 弹窗标题栏不设文字（与 B站 界面一致；内容区已有 h3 标题，避免重复）
    try { this.index = await this.plugin.loadFavIndex(); } catch (e) { this.index = {}; }
    // 清理失效索引：对应笔记文件已被删除的条目不再算"已生成"
    try { this.pruneIndex(); } catch (e) { /* ignore */ }
    // 先把上次的缓存铺出来，窗口立刻有内容，再在后台连抖音刷新
    try {
      const cache = this.plugin.getFavCacheSync();
      if (!cache.at) {
        const disk = await this.plugin.loadFavCache();
        this.plugin._favCache = disk;
      }
      this.applyCache(this.plugin.getFavCacheSync());
    } catch (e) { /* ignore */ }
    this.render();
    try { this.renderGrid(); } catch (e) { /* ignore */ }
    this.connect().catch((e) => this.setStatus(`初始化失败：${e.message}`));
  }

  /** 校验索引里每个笔记路径是否仍存在于 vault，不存在的清掉（角标/筛选/计数随之归位） */
  pruneIndex() {
    const ids = Object.keys(this.index || {});
    if (!ids.length) return;
    let dirty = false;
    for (const id of ids) {
      const p = this.index[id];
      let ok = false;
      try {
        const f = p ? this.plugin.app.vault.getAbstractFileByPath(p) : null;
        ok = !!(f && f.stat);
      } catch (e) { ok = false; }
      if (!ok) { delete this.index[id]; dirty = true; }
    }
    if (dirty) {
      try { this.plugin.saveFavIndex(this.index).catch(() => {}); } catch (e) { /* ignore */ }
    }
  }

  /** 把缓存里的条目/收藏夹铺到界面上（不联网） */
  applyCache(cache) {
    if (!cache) return;
    if (cache.folders && cache.folders.length && !this.folders.length) {
      this.folders = cache.folders.slice();
    }
    // 还没选收藏夹（刚打开窗口）就不铺条目；
    // 选了之后（含收藏夹模式）先把上次的缓存铺上秒开，随后 loadPage 用接口第 1 页整体重建覆盖
    if (!this.picked) return;
    const page = (cache.bySource && cache.bySource[this.source]) || null;
    if (!page || !Array.isArray(page.items) || !page.items.length) return;
    if (this.items.length) return;
    this.items = page.items.slice();
    this.byId.clear();
    for (const it of this.items) if (it && it.id) this.byId.set(it.id, it);
    this.cursor = Number(page.cursor) || 0;
    this.hasMore = page.hasMore !== false;
    if (page.total) this.total = Number(page.total) || 0;
    this.cachedAt = Number(page.at) || Number(cache.at) || 0;
    this._cacheShown = true;   // 当前界面是缓存铺的，刷新失败时要如实说明
  }

  onClose() {
    // 关窗即停掉这批生成，避免窗口没了还在后台继续写库
    this.cancelled = true;
    // 常驻 webview 一直挂在插件的隐藏宿主里，不随窗口销毁（下次打开直接就绪）
    this.wv = null;
    this.fwv = null;
    this.fwvOk = false;
    this.contentEl.empty();
  }

  /* ---------- 骨架 ---------- */
  render() {
    const c = this.contentEl;
    c.empty();
    c.addClass("vns-fav-view");

    const head = c.createDiv({ cls: "vns-fav-head" });
    const t = head.createDiv({ cls: "vns-fav-head-title" });
    t.createEl("h3", { text: "抖音收藏" });
    this.countEl = t.createSpan({ cls: "vns-fav-count", text: "0 条" });
    // 平台切换放在标题旁（次要导航），不跟右侧的「收藏夹 / 生成笔记」抢位置
    const biliBtn = t.createEl("button", { cls: "clickable-icon vns-fav-switch" });
    setIcon(biliBtn, "arrow-right-left");
    biliBtn.createSpan({ text: "B站收藏" });
    biliBtn.title = "切换到 B站 收藏夹";
    biliBtn.onclick = () => { try { this.close(); } catch (e) { /* ignore */ } this.plugin.openFavHub("bili"); };

    // 头部右侧：收藏夹选择 + 生成笔记（主按钮）
    const tools = head.createDiv({ cls: "vns-fav-tools" });
    this.folderSel = tools.createEl("select", { cls: "dropdown vns-fav-folder" });
    this.fillFolderSel();
    this.folderSel.onchange = () => this.switchSource(this.folderSel.value);
    this.genBtn = tools.createEl("button", { cls: "mod-cta", text: "生成笔记" });
    this.genBtn.onclick = () => {
      if (this.busy) { this.cancelled = true; return; }
      this.generateSelected();
    };

    // 功能条：搜索 | 筛选 | 排序 | 模式 | 刷新 | 登录
    const bar = c.createDiv({ cls: "vns-fav-bar" });
    this.searchEl = bar.createEl("input", { cls: "vns-fav-search", type: "search", placeholder: "搜索文案 / 作者…" });
    this.searchEl.oninput = () => {
      this.query = this.searchEl.value.trim().toLowerCase();
      clearTimeout(this._searchTimer);
      this._searchTimer = setTimeout(() => {
        if (!this.gridEl || !this.gridEl.isConnected) return;
        this.renderGrid();
      }, 120);
    };
    // 筛选/排序/模式合并为一个下拉，减少视觉噪音
    this.filterSel = bar.createEl("select", { cls: "dropdown vns-fav-filter" });
    for (const [v, label] of [
      ["all", "全部"], ["new", "未生成"], ["done", "已生成"], ["video", "视频"], ["image", "图文"],
      ["sort:digg", "按点赞排序"], ["sort:dur", "按时长排序"],
      ["mode:heavy", "重量模式"], ["mode:light", "轻量模式"],
    ]) {
      this.filterSel.createEl("option", { value: v, text: label });
    }
    this.filterSel.onchange = () => {
      const v = String(this.filterSel.value || "all");
      if (v.startsWith("sort:")) { this.sort = v.slice(5); this.renderGrid(); }
      else if (v.startsWith("mode:")) {
        this.mode = v.slice(5);
        this.renderGrid();
      } else { this.filter = v; this.renderGrid(); }
    };

    const refreshBtn = bar.createEl("button", { cls: "clickable-icon vns-fav-icon-btn", attr: { "aria-label": "刷新列表" } });
    setIcon(refreshBtn, "refresh-cw");
    refreshBtn.title = "刷新列表";
    refreshBtn.onclick = () => {
      this.items = [];
      this.byId.clear();
      this.cursor = 0;
      this.hasMore = true;
      this.selected.clear();
      this.source = "";
      this.sourceName = "全部收藏";
      if (this.folderSel) this.folderSel.value = "";
      this.renderGrid();
      if (this.moreBtn) { this.moreBtn.setText("加载更多"); this.moreBtn.disabled = false; }
      this.plugin._favApiDownUntil = 0;
      this.plugin._favPlainDownUntil = 0;
      this.loadPage({ force: true });
    };

    const connectBtn = bar.createEl("button", { cls: "clickable-icon vns-fav-icon-btn", attr: { "aria-label": "连接抖音或登录" } });
    setIcon(connectBtn, "log-in");
    connectBtn.title = "连接抖音 / 登录";
    connectBtn.onclick = () => this.plugin.openFavSync();

    this.gridEl = c.createDiv({ cls: "vns-fav-grid" });

    const foot = c.createDiv({ cls: "vns-fav-foot" });
    this.statusEl = foot.createSpan({ cls: "vns-fav-status", text: "…", attr: { role: "status", "aria-live": "polite" } });
    this.moreBtn = foot.createEl("button", { text: "加载更多" });
    this.moreBtn.onclick = () => this.loadPage();
    this.selInfoEl = foot.createSpan({ cls: "vns-fav-selinfo", text: "" });
    this.failEl = c.createDiv({ cls: "vns-fav-fail is-empty", attr: { role: "status", "aria-live": "polite" } });
    const selAll = foot.createEl("button", { text: "全选" });
    selAll.onclick = () => this.toggleSelectVisible(true);
    const selNone = foot.createEl("button", { text: "清空" });
    selNone.onclick = () => { this.selected.clear(); this.renderGrid(); };
    // 提示文字已并入状态行，不再单独显示

    /* 隐藏的抖音页（仅用于出签取数，不可见） */
    this.wvBox = c.createDiv({ cls: "vns-fav-wvbox" });
  }

  setStatus(text) { if (this.statusEl) this.statusEl.setText(text); }

  /* ---------- 连接与分页 ---------- */
  async connect() {
    // 复用插件里常驻的抖音页（挂在隐藏宿主里，不塞进本窗口，避免关窗被销毁）
    try {
      const got = this.plugin.getFavWebviews();
      this.wv = got.wv;
      this.fwv = got.fwv;
      this.fwvOk = !!this.plugin._favFwvOk;
    } catch (e) { /* ignore */ }
    if (this.plugin._favSignerOk) {
      this.ready = true;
      if (this.picked) {
        if (this.items.length) {
          this.setStatus(`已载入 ${this.items.length} 条${this.total ? ` / 共 ${this.total} 条` : ""}（刷新中）｜勾选后点「生成笔记」`);
        }
        if (!this.items.length || (this.hasMore && Date.now() - (this.cachedAt || 0) > 5 * 60 * 1000)) await this.loadPage();
      } else {
        this.setStatus("已连上抖音｜先在上方选一个收藏夹（或选「全部收藏」）");
      }
      this.loadFolderList().catch(() => {});
      return;
    }
    const cachedHint = this.items.length && this.cachedAt
      ? `（已显示 ${this.items.length} 条缓存，约 ${Math.max(1, Math.round((Date.now() - this.cachedAt) / 60000))} 分钟前）`
      : "";
    this.setStatus(`正在连接抖音${cachedHint}…`);
    if (!this.wv) return;
    const ok = await this.plugin.waitFavSigner(this.wv, 45000);
    this.plugin._favSignerOk = ok;
    if (!ok) {
      this.setStatus(`没连上：请在「连接抖音 / 登录」的窗口里扫码登录，然后回来点「刷新列表」${cachedHint}`);
      return;
    }
    this.ready = true;
    if (this.picked) {
      if (!this.items.length) await this.loadPage();
    } else {
      this.setStatus("已连上抖音｜先在上方选一个收藏夹（或选「全部收藏」）");
    }
    this.loadFolderList().catch(() => {});
  }

  /* ---------- 收藏夹 ---------- */
  fillFolderSel() {
    if (!this.folderSel) return;
    this.folderSel.empty();
    this.folderSel.createEl("option", { value: "__none", text: "— 选择收藏夹 —" });
    this.folderSel.createEl("option", { value: "", text: "全部收藏" });
    for (const f of this.folders) {
      this.folderSel.createEl("option", { value: f.id, text: `${f.name || "收藏夹"}（${f.total}）` });
    }
    this.folderSel.value = this.picked ? this.source : "__none";
  }

  /** 默认选中收藏夹列表里的第一个并自动加载（用户手动选过就不再抢） */
  maybeAutoPickFolder(list) {
    if (this.picked) return false;
    const arr = (list || []).filter((f) => f && f.id);
    if (!arr.length) return false;
    const first = arr[0];
    if (this.folderSel) {
      try { this.folderSel.value = String(first.id); } catch (e) { /* ignore */ }
    }
    this.setStatus(`默认载入收藏夹「${first.name || "收藏夹"}」${first.total ? `（共 ${first.total} 条）` : ""}…`);
    this.switchSource(String(first.id)).catch(() => {});
    return true;
  }

  async ensureFolderWv() {
    if (!this.fwv) {
      try { this.fwv = this.plugin.getFavWebviews().fwv; } catch (e) { /* ignore */ }
    }
    if (!this.fwv) return null;
    if (this.fwvOk) return this.fwv;
    if (this.plugin._favFwvOk) { this.fwvOk = true; return this.fwv; }
    this.setStatus("正在连接抖音收藏夹页…");
    // 读收藏夹只用 DOM/React 扫描，不需要 webSignUrl；只要页面真的渲染出来了就能读。
    let ready = await this.plugin.waitDouyinPage(this.fwv, 30000);
    if (!ready) ready = await this.plugin.waitFavSigner(this.fwv, 12000);
    if (!ready) {
      try { await this.plugin.probeDouyinFolders(this.fwv, "gallery-fwv-not-ready"); } catch (e) { /* ignore */ }
      this.setStatus("收藏夹页没打开（可能遇到抖音验证页），可点「刷新列表」重试");
      return this.fwv;
    }
    this.fwvOk = true;
    this.plugin._favFwvOk = true;
    return this.fwv;
  }

  async navWv(wv, url, waitMs) {
    try {
      if (typeof wv.loadURL === "function") await wv.loadURL(url);
      else wv.setAttribute("src", url);
    } catch (e) {
      try { wv.setAttribute("src", url); } catch (e2) { /* ignore */ }
    }
    await new Promise((r) => setTimeout(r, waitMs || 3000));
  }

  async loadFolderList() {
    if (this.foldersLoading) return;
    this.foldersLoading = true;
    try {
      const wv = await this.ensureFolderWv();
      if (!wv || !this.fwvOk) {
        try { await this.plugin.probeDouyinFolders(this.fwv || wv, "gallery-fwv-unready"); } catch (e) { /* ignore */ }
        return;
      }
      // 接口优先：/collects/list/ 返回的夹 id 一定准确；
      // DOM 页面扫描在抖音改版后可能抓到错 id（→ 按错的夹 id 取视频 = 串夹）
      try {
        const apiList = await this.plugin.apiDouyinFolders(wv).catch(() => null);
        if (apiList && apiList.ok && apiList.folders && apiList.folders.length) {
          this.folders = apiList.folders;
          this.fillFolderSel();
          this.plugin.putFavCache({ folders: apiList.folders }).catch(() => {});
          try { this.plugin.prefetchFavFolders(wv).catch(() => {}); } catch (e) { /* ignore */ }
          if (!this.maybeAutoPickFolder(this.folders)) {
            this.setStatus(`收藏夹 ${this.folders.length} 个｜选一个，或选「全部收藏」`);
          }
          return;
        }
      } catch (e) { /* 接口失败走 DOM 扫描兜底 */ }
      // 就停在普通收藏页：loadDouyinFolders 会自己点「收藏夹」tab。
      // （不再默认导航到 showSubTab 深链，深链容易掉进验证码中间页）
      let list = await this.plugin.loadDouyinFolders(wv);
      if (!list || !list.length) {
        await new Promise((r) => setTimeout(r, 4000));
        list = await this.plugin.loadDouyinFolders(wv);
      }
      if (!list || !list.length) {
        // 兜底：部分账号只有深链才会渲染收藏夹，试一次再回来
        await this.navWv(wv, this.plugin.douyinFolderUrl(), 3500);
        list = await this.plugin.loadDouyinFolders(wv);
        await this.navWv(wv, "https://www.douyin.com/user/self?showTab=favorite_collection", 2000);
      }
      if (!list || !list.length) {
        try { await this.plugin.probeDouyinFolders(wv, "gallery-empty-after-fallback"); } catch (e) { /* ignore */ }
      }
      if (list && list.length) {
        this.folders = list;
        this.fillFolderSel();
        this.plugin.putFavCache({ folders: list }).catch(() => {});
        try { this.plugin.prefetchFavFolders(wv).catch(() => {}); } catch (e) { /* ignore */ }
        // 默认选中收藏夹列表里的第一个（用户没手动选过时）
        this.maybeAutoPickFolder(this.folders);
        const cur = (this.statusEl && this.statusEl.textContent) || "";
        if (/正在连接抖音|已连上抖音/.test(cur)) {
          this.setStatus(this.picked
            ? `已载入 ${this.items.length} 条${this.total ? ` / 共 ${this.total} 条` : ""}｜收藏夹 ${list.length} 个｜勾选后点「生成笔记」`
            : `收藏夹 ${list.length} 个｜正在载入…`);
        }
      }
    } finally {
      this.foldersLoading = false;
    }
  }

  async switchSource(id) {
    const fid = String(id || "");
    if (fid === "__none") {
      // 用户改回占位项：收起选择，清空列表等待选夹
      if (!this.picked) return;
      this.picked = false;
      this._loadGen = (this._loadGen || 0) + 1;
      this._loadSource = "";
      this.loading = false;
      this.source = "";
      this.sourceName = "";
      this.selected.clear();
      this.items = [];
      this.byId.clear();
      this.cursor = 0;
      this.hasMore = true;
      this.total = 0;
      this.setStatus("先在上方选择一个收藏夹（或选「全部收藏」）");
      this.renderGrid();
      return;
    }
    if (this.picked && fid === this.source) return;
    // 换夹 = 作废所有在飞请求：晚到的旧结果不许再写进列表/缓存（0.9.16 串夹根因）
    this._loadGen = (this._loadGen || 0) + 1;
    this._loadSource = "";
    this.loading = false;
    this.picked = true;
    this.source = fid;
    this.selected.clear();
    this.items = [];
    this.byId.clear();
    this.cursor = 0;
    this.hasMore = true;
    this.total = 0;
    this._cacheShown = false;
    if (!fid) this.sourceName = "全部收藏";
    else {
      const folder = this.folders.find((f) => f.id === fid);
      this.sourceName = folder ? (folder.name || "收藏夹") : "收藏夹";
      if (folder && folder.total) this.total = Number(folder.total) || 0;
    }
    // 该分类有缓存就秒开，随后再刷新
    try { this.plugin.touchFavRecent(fid); } catch (e) { /* ignore */ }
    try { this.applyCache(this.plugin.getFavCacheSync()); } catch (e) { /* ignore */ }
    this.renderGrid();
    if (this.moreBtn) { this.moreBtn.setText("加载更多"); this.moreBtn.disabled = false; }
    if (!this.ready) {
      // 第二次打开窗口时签名器可能还没就绪：等连接就绪再读，而不是静默放弃
      this.setStatus(`正在连接抖音，连上后自动读取「${this.sourceName}」…`);
      const t0 = Date.now();
      while (!this.ready && this.picked && String(this.source) === fid && Date.now() - t0 < 45000) {
        await new Promise((r) => setTimeout(r, 400));
      }
      if (!this.ready) { this.setStatus("抖音连接超时，请关闭窗口重新打开"); return; }
      if (!this.picked || String(this.source) !== fid) return;
    }
    if (!fid) { await this.loadPage(); return; }
    if (!this.folders.find((f) => f.id === fid)) { this.setStatus("收藏夹信息丢失，请点「刷新列表」重来"); return; }
    if (this._cacheShown) {
      // 缓存只当占位：仍然从接口第 1 页整体重建，避免旧顺序/已删的视频造成错位或空洞
      this.cursor = 0;
      this.hasMore = true;
    }
    this.setStatus(this.items.length
      ? `已显示 ${this.items.length} 条缓存${this.total ? ` / 共 ${this.total} 条` : ""}，正在刷新…`
      : `正在读取「${this.sourceName}」…`);
    await this.loadPage();
  }

  async loadPage(opts) {
    opts = opts || {};
    if (!this.ready || !this.hasMore) return;
    if (!this.picked) return;
    const inFolder = !!this.source;
    // 本次请求认领的夹：之后每个 await 回来都核对「夹没换、请求没被作废」，
    // 否则上一夹的晚到结果会被记到新夹名下（0.9.16 串夹的根因）。
    let runSource = String(this.source || "");
    if (this.loading && this._loadSource === runSource) return;   // 同一夹的请求还在飞，别重复发
    const runGen = (this._loadGen = (this._loadGen || 0) + 1);
    const alive = () => this._loadGen === runGen && String(this.source || "") === runSource && this.picked;
    this._loadSource = runSource;
    this.loading = true;
    this.plugin._favLoadUntil = Date.now() + 20000;   // 预取看到这个就让路，别和前台抢请求
    this.moreBtn.setText("正在加载…");
    this.moreBtn.disabled = true;
    try {
      let res;
      let via = "";
      if (inFolder) {
        // 直连失败过一次 → 10 分钟内直接走兜底：签名器等待每次 30 秒起步，比兜底还慢
        const apiDown =
          Number(this.plugin._favApiDownUntil || 0) > Date.now() && !opts.force;
        const wv2 = this.fwv || this.wv;
        if (apiDown) {
          res = { ok: false, err: "api-down" };
          this.setStatus("直连上次没通，这次直接走兜底（更快）…");
        } else {
        // 优先直连接口（/collects/video/list/，与收藏夹归属表同一通道，实测可用）；
        // 点击自动化（点开收藏夹卡片抓 aweme_list）仅作兜底——抖音改版后 React/DOM 选择器易失效。
        res = await this.plugin.apiDouyinFolderItems(wv2, this.source, this.cursor, 20)
          .catch((e) => ({ ok: false, err: String((e && e.message) || e) }));
        if (!alive()) return;
        if (res && res.ok) via = "api";
        if (!res || !res.ok) {
          // 该夹 id 可能来自旧的页面扫描或过期缓存：按名称从接口重新解析一次 id 再试
          try {
            const fl = await this.plugin.apiDouyinFolders(wv2).catch(() => null);
            if (!alive()) return;
            const hit = ((fl && fl.ok && fl.folders) || []).find((f) => f && String(f.name || "") === String(this.sourceName || ""));
            if (hit && hit.id && String(hit.id) !== String(this.source)) {
              const res2 = await this.plugin.apiDouyinFolderItems(wv2, hit.id, this.cursor, 20).catch(() => null);
              if (!alive()) return;
              if (res2 && res2.ok) {
                res = res2; via = "api"; this.source = String(hit.id);
                runSource = String(hit.id);   // 夹 id 换了但仍是同一个夹，继续按新 id 记账
                if (this._loadSource !== runSource) this._loadSource = runSource;
                // 同步纠正夹列表里的 id，下次直接用对的
                const fhit = this.folders.find((f) => String(f.name || "") === String(this.sourceName || ""));
                if (fhit) fhit.id = String(hit.id);
              }
            }
          } catch (e) { /* 解析失败就走原兜底 */ }
        }
        }
        if (via === "api") this.plugin._favApiDownUntil = 0;
        else if (!apiDown) this.plugin._favApiDownUntil = Date.now() + 10 * 60 * 1000;
        if ((!res || !res.ok)) {
          const tap = await this.plugin.fetchDouyinFolderPage(wv2, this.source, this.cursor, 20, { totalHint: this.total });
          if (!alive()) return;
          if (tap && tap.ok) { res = tap; via = "tap"; }
        }
      } else {
        res = await this.plugin.fetchDouyinFavPage(this.wv, this.cursor, 20);
        if (!alive()) return;
        if (res && res.ok) via = "fav";
      }
      if (!res || !res.ok) {
        const msg = (res && (res.err || res.status)) || "未知错误";
        if (res && res.blocked) this.setStatus("抖音风控拦了一次，等 20 秒自动重试…");
        else this.setStatus(`读取${inFolder ? `「${this.sourceName}」` : ""}失败：${msg}（可点「连接抖音 / 登录」重新登录后刷新）`);
        if (res && res.blocked) {
          await new Promise((r) => setTimeout(r, 20000));
          if (!alive()) return;
          if (this._loadSource === runSource) { this._loadSource = ""; this.loading = false; }
          if (this.moreBtn) { this.moreBtn.setText("加载更多"); this.moreBtn.disabled = false; }
          return this.loadPage(opts);
        }
        if (inFolder && !this.items.length) {
          this.setStatus(`没能读到「${this.sourceName}」里的视频：${msg}。为避免把别的收藏夹混进来，不再从页面抓取——点「加载更多」重试，或先点「连接抖音 / 登录」后回到这里刷新。`);
        } else if (inFolder && this._cacheShown && this.items.length) {
          this.setStatus(`刷新「${this.sourceName}」失败：${msg}｜先显示上次的缓存（${Math.max(1, Math.round((Date.now() - (this.cachedAt || 0)) / 60000))} 分钟前），点「加载更多」重试`);
        }
        return;
      }
      if (!alive()) return;
      if (res.total) this.total = Number(res.total) || this.total;
      if (inFolder && via === "api" && this.cursor === 0) {
        // 直连接口第 1 页 = 唯一事实来源：整体重建，冲掉任何预铺/兜底路径可能残留的串夹条目
        this.items = (res.items || []).filter((it) => it && it.id);
        this.byId.clear();
        for (const it of this.items) this.byId.set(it.id, it);
      } else {
        const fresh = (res.items || []).filter((it) => it && it.id && !this.byId.has(it.id));
        for (const it of fresh) {
          this.byId.set(it.id, it);
          this.items.push(it);
        }
      }
      this.cursor = Number(res.cursor) || 0;
      this.hasMore = !!res.hasMore;
      // tap 兜底常常只抓到部分（页面还没请求到某页）：夹总数已知且没抓满 → 保持「还能再试」
      if (inFolder && via === "tap" && this.total && this.items.length < this.total) this.hasMore = true;
      this.setStatus(`${inFolder ? `「${this.sourceName}」` : ""}已载入 ${this.items.length} 条${this.total ? ` / 共 ${this.total} 条` : ""}｜勾选后点「生成笔记」`);
      this.renderGrid();
      // 落缓存：下次打开这个窗口直接铺出来。tap 结果也落盘——v0.9.15 起每条响应都按
      // collects_id 校验过归属，串夹风险已消除；不落盘就会让同一个夹每次打开都重走最慢路径。
      this._cacheShown = false;   // 已经是现读的数据，不再是缓存
      if (via === "api" || via === "fav" || (via === "tap" && inFolder && this.items.length)) {
        const keep = Math.min(this.items.length, 100);
        this.plugin.putFavCache({
          source: runSource,
          page: { items: this.items.slice(0, keep), cursor: Math.min(Number(this.cursor) || 0, keep), hasMore: this.hasMore, total: this.total, at: Date.now() }
        }).catch(() => {});
      }
      // 收藏夹模式：接口报的总数比已载入多就自动翻页拉满（打开一个夹就该看到夹里的全部视频）
      if (inFolder && via === "api" && this.hasMore && this.total && this.items.length < this.total) {
        for (let i = 0; i < 20 && this.hasMore && this.items.length < this.total; i++) {
          await new Promise((r) => setTimeout(r, 800));
          if (!alive()) break;
          this.plugin._favLoadUntil = Date.now() + 20000;
          let res2 = null;
          try {
            res2 = await this.plugin.apiDouyinFolderItems(this.fwv || this.wv, this.source, this.cursor, 20);
          } catch (e) { res2 = null; }
          if (!res2 || !res2.ok) break;
          if (res2.total) this.total = Number(res2.total) || this.total;
          const fresh2 = (res2.items || []).filter((it) => it && it.id && !this.byId.has(it.id));
          for (const it of fresh2) { this.byId.set(it.id, it); this.items.push(it); }
          this.cursor = Number(res2.cursor) || 0;
          this.hasMore = !!res2.hasMore;
          this.setStatus(`「${this.sourceName}」已载入 ${this.items.length} 条${this.total ? ` / 共 ${this.total} 条` : ""}（自动翻页中…）｜勾选后点「生成笔记」`);
          this.renderGrid();
          const keepAuto = Math.min(this.items.length, 100);
          this.plugin.putFavCache({
            source: runSource,
            page: { items: this.items.slice(0, keepAuto), cursor: Math.min(Number(this.cursor) || 0, keepAuto), hasMore: this.hasMore, total: this.total, at: Date.now() }
          }).catch(() => {});
        }
      }
    } finally {
      if (this._loadSource === runSource) {
        this._loadSource = "";
        this.loading = false;
        if (this.moreBtn) {
          this.moreBtn.setText(this.hasMore ? "加载更多" : "没有更多了");
          this.moreBtn.disabled = !this.hasMore;
        }
      }
    }
  }

  /** 收藏夹正文兜底：接口没返回条目时，退回“页面 DOM 取 id + 逐条取详情”的老路子 */
  /** @deprecated 会抓到页面上任意 /video/ 链接（含别的夹/全部收藏），收藏夹模式已不再调用 */
  /* ---------- 列表渲染 ---------- */
  coverFor(item) {
    return item.cover || (item.imgs && item.imgs[0]) || "";
  }

  /** 点卡片：有笔记就打开，没有就先生成；同时弹出播放器 */
  async openItem(item) {
    if (this.busy) return;
    const url = `https://www.douyin.com/video/${item.id}`;
    const known = this.index[item.id];
    let path = known && this.app.vault.getAbstractFileByPath(known) ? known : "";
    if (!path) {
      this.busy = true;
      this.setStatus(`正在生成笔记：${this.plugin.favTitle(item)}（${this.mode === "heavy" ? "体积/转录，约 1-3 分钟" : "轻量"}）`);
      try {
        path = await this.plugin.importFavItem(item, this.mode, {
          summarize: this.plugin.settings.autoSummarize,
          transcribe: this.mode === "heavy",
          subFolder: this.source ? (this.sourceName || "") : "",
        });
        this.index[item.id] = path;
        await this.plugin.saveFavIndex(this.index);
      } catch (e) {
        this.setStatus(`❌ 生成失败：${e.message}`);
        new Notice(`生成失败：${e.message}`, 8000);
        this.busy = false;
        return;
      }
      this.busy = false;
      this.renderGrid();
    }
    this.setStatus(`已打开：${path}`);
    await this.app.workspace.openLinkText(path, "", false);
    await this.plugin.playVideoUrl(url);
  }

  visibleItems() {
    let list = this.items.slice();
    if (this.query) {
      list = list.filter((it) => `${it.desc || ""} ${it.author || ""}`.toLowerCase().includes(this.query));
    }
    if (this.filter === "new") list = list.filter((it) => !this.index[it.id]);
    if (this.filter === "done") list = list.filter((it) => !!this.index[it.id]);
    if (this.filter === "video") list = list.filter((it) => it.type !== "image");
    if (this.filter === "image") list = list.filter((it) => it.type === "image");
    if (this.sort === "digg") list.sort((a, b) => (b.digg || 0) - (a.digg || 0));
    if (this.sort === "dur") list.sort((a, b) => (b.dur || 0) - (a.dur || 0));
    return list;
  }

  renderGrid() {
    if (!this.gridEl) return;
    const list = this.visibleItems();
    this.gridEl.empty();
    this.plugin._coverImgs = new Map();   // 本次渲染的封面 img，下载完成后原地换热图（不重排）
    if (!list.length) {
      this.gridEl.createDiv({ cls: "vns-fav-empty", text: this.items.length ? "没有符合筛选条件的收藏——清空搜索词，或把筛选切回「全部」" : (this.picked ? "这个收藏夹还没载入内容，稍等或点「刷新列表」" : "先在上方选择一个收藏夹（或选「全部收藏」）") });
    }
    for (const item of list) {
      const done = this.index[item.id];
      const card = this.gridEl.createDiv({ cls: "vns-fav-card" });
      if (this.selected.has(item.id)) card.addClass("is-selected");
      if (done) card.addClass("is-done");
      if (item.type === "image") card.addClass("is-image");

      const thumb = card.createDiv({ cls: "vns-fav-thumb" });
      const check = thumb.createEl("input", { cls: "vns-fav-check", type: "checkbox" });
      check.checked = this.selected.has(item.id);
      check.onchange = () => {
        if (check.checked) this.selected.add(item.id); else this.selected.delete(item.id);
        card.toggleClass("is-selected", check.checked);
        this.updateSelInfo();
      };
      check.onclick = (ev) => ev.stopPropagation();
      const play = () => this.plugin.playVideoUrl(`https://www.douyin.com/video/${item.id}`);
      thumb.tabIndex = 0;
      thumb.setAttribute("role", "button");
      thumb.setAttribute("aria-label", `播放：${this.plugin.favTitle(item) || item.id}`);
      thumb.onclick = play;
      thumb.onkeydown = (ev) => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); play(); } };
      const localCover = this.plugin.coverLocalPath(item.id);
      const src = localCover ? this.app.vault.adapter.getResourcePath(localCover) : this.coverFor(item);
      if (src) {
        const img = thumb.createEl("img", { attr: { loading: "lazy", src: src, alt: "" } });
        let triedRemote = false;
        img.onerror = () => {
          if (localCover && !triedRemote) {
            const remote = this.coverFor(item);
            if (remote) { triedRemote = true; img.src = remote; return; }
          }
          img.remove(); thumb.addClass("is-broken");
        };
        if (!localCover && this.plugin.settings.favCoverCache !== false) {
          this.plugin._coverImgs.set(String(item.id), img);   // 落盘后原地换成本地图
        }
      } else {
        thumb.addClass("is-broken");
      }
      if (item.dur) thumb.createSpan({ cls: "vns-fav-dur", text: fmtTime(item.dur) });
      if (item.type === "image") thumb.createSpan({ cls: "vns-fav-tagtype", text: "图文" });
      if (done) thumb.createSpan({ cls: "vns-fav-donetag", text: "已生成" });

      const body = card.createDiv({ cls: "vns-fav-body" });
      const titleText = this.plugin.favTitle(item) || item.id;
      const titleEl = body.createDiv({ cls: "vns-fav-title", text: titleText });
      titleEl.setAttribute("title", titleText);
      titleEl.tabIndex = 0;
      titleEl.setAttribute("role", "button");
      titleEl.setAttribute("aria-label", `播放：${titleText}`);
      const playByTitle = () => this.plugin.playVideoUrl(`https://www.douyin.com/video/${item.id}`);
      titleEl.onclick = playByTitle;
      titleEl.onkeydown = (ev) => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); playByTitle(); } };
      const meta = body.createDiv({ cls: "vns-fav-meta-line" });
      meta.createSpan({ cls: "vns-fav-author", text: `@${item.author || "抖音"}` });
      if (item.digg) {
        const st = meta.createSpan({ cls: "vns-fav-stat" });
        setIcon(st, "thumbs-up"); st.setAttribute("aria-hidden", "true");
        st.createSpan({ text: this.plugin.favNum(item.digg) });
      }
      if (item.comment) {
        const st = meta.createSpan({ cls: "vns-fav-stat" });
        setIcon(st, "message-circle"); st.setAttribute("aria-hidden", "true");
        st.createSpan({ text: this.plugin.favNum(item.comment) });
      }

      const acts = body.createDiv({ cls: "vns-fav-card-actions" });
      const one = acts.createEl("button", { cls: "is-accent", text: done ? "打开笔记" : "生成" });
      if (done) one.onclick = () => this.app.workspace.openLinkText(done, "", false);
      else one.onclick = () => this.generateOne(item, one);
      const openLink = acts.createEl("button", { cls: "is-ghost", text: "打开" });
      openLink.onclick = () => this.plugin.playVideoUrl(`https://www.douyin.com/video/${item.id}`);
    }
    if (list.length && this.plugin.settings.favCoverCache !== false) this.plugin.prefetchCovers(this.items).catch(() => {});
    const doneCount = this.items.filter((it) => !!this.index[it.id]).length;
    this.countEl.setText(`${this.items.length}${this.total ? "/" + this.total : ""} 条`);
    this.updateSelInfo();
  }

  updateSelInfo() {
    const n = this.selected.size;
    this.selInfoEl.setText(n ? `已选 ${n} 条` : "未选择");
    if (this.busy) {
      // 生成中：按钮变成「停止」，随时能中断这批任务
      this.genBtn.setText("停止生成");
      this.genBtn.disabled = false;
      return;
    }
    this.genBtn.setText(n ? `生成选中（${n}）` : "生成笔记");
    this.genBtn.disabled = !n;
  }

  toggleSelectVisible(on) {
    for (const item of this.visibleItems()) {
      if (on) this.selected.add(item.id); else this.selected.delete(item.id);
    }
    this.renderGrid();
  }

  /* ---------- 生成 ---------- */
  async generateOne(item, btn) {
    if (this.busy) return;
    this.busy = true;
    const label = btn ? btn.getText() : "";
    if (btn) { btn.setText("处理中…"); btn.disabled = true; }
    try {
      this.setStatus(`正在生成：${this.plugin.favTitle(item)}（${this.mode === "heavy" ? "下载视频 + 转录，可能要几分钟" : "轻量"}）`);
      const path = await this.plugin.importFavItem(item, this.mode, {
        summarize: this.plugin.settings.autoSummarize,
        transcribe: this.mode === "heavy",
        subFolder: this.source ? (this.sourceName || "") : "",
        smart: true,   // 单条生成：转录拿不到东西时允许改走画面笔记
      });
      this.index[item.id] = path;
      await this.plugin.saveFavIndex(this.index);
      this.selected.delete(item.id);
      this.setStatus(`✅ 已生成：${path}`);
      new Notice(`已生成笔记：${path}`, 5000);
    } catch (e) {
      this.setStatus(`❌ 生成失败：${e.message}`);
      new Notice(`生成失败：${e.message}`, 8000);
    } finally {
      this.busy = false;
      if (btn) { btn.setText(label || "生成"); btn.disabled = false; }
      this.renderGrid();
    }
  }

  async generateSelected() {
    if (this.busy) return;
    const ids = Array.from(this.selected);
    if (!ids.length) return;
    this.busy = true;
    this.cancelled = false;
    this.updateSelInfo();   // 按钮此刻变成「停止生成」并保持可点
    let ok = 0;
    let fail = 0;
    const failed = [];
    try {
      let started = 0;
      let dirty = false;
      // 常驻 worker 在的话 GPU 侧本来就是串行的，并发提到 3 只多跑网络/摘要；没有 worker 时要
      // 起独立进程（每个都加载 large-v3，约 3 GB 显存），维持 2 避免爆显存
      const conc = (this.plugin._asrWorker && !this.plugin._asrWorker.dead) ? 3 : 2;
      await mapLimit(ids, conc, async (id) => {
        if (this.cancelled) return;
        const item = this.byId.get(id);
        if (!item) return;
        started += 1;
        this.setStatus(`批量生成 ${started}/${ids.length}：${this.plugin.favTitle(item)}`);
        try {
          const path = await this.plugin.importFavItem(item, this.mode, {
            summarize: this.plugin.settings.autoSummarize,
            transcribe: this.mode === "heavy",
            subFolder: this.source ? (this.sourceName || "") : "",
          });
          this.index[item.id] = path;
          this.selected.delete(item.id);
          dirty = true;
          ok += 1;
        } catch (e) {
          fail += 1;
          failed.push({ id: item.id, title: this.plugin.favTitle(item), msg: (e && e.message) || String(e) });
          console.debug("[vns] 批量生成失败", item.id, e.message);
        }
        // 并发时不要每条都整墙重建，收尾统一刷一次
      });
      if (dirty) await this.plugin.saveFavIndex(this.index);
      if (this.cancelled) this.setStatus(`已停止：已完成 ${ok} / ${ids.length}`);
    } finally {
      this.busy = false;
    }
    const tail = this.cancelled ? "（已手动停止）" : "";
    this.setStatus(`批量完成${tail}：成功 ${ok} 篇${fail ? `，失败 ${fail} 篇（见下方清单）` : ""}`);
    this.failed = fail ? failed : null;
    if (!fail && ok) new Notice(`抖音收藏：生成 ${ok} 篇笔记`, 6000);
    this.renderFailed();
    this.renderGrid();
  }

  /** 批量失败明细：留在窗口里（不再只是一条 12 秒就消失的提示），可整体重试 */
  renderFailed() {
    if (!this.failEl) return;
    const list = this.failed || [];
    this.failEl.empty();
    this.failEl.toggleClass("is-empty", !list.length);
    if (!list.length) return;
    const head = this.failEl.createDiv({ cls: "vns-fav-fail-head" });
    head.createEl("span", { cls: "vns-fav-fail-title", text: `${list.length} 条没生成成功` });
    const retryAll = head.createEl("button", { text: "重试失败项", cls: "mod-cta" });
    retryAll.onclick = () => this.retryFailed();
    const dismiss = head.createEl("button", { text: "知道了" });
    dismiss.onclick = () => { this.failed = null; this.renderFailed(); };
    for (const f of list) {
      const row = this.failEl.createDiv({ cls: "vns-fav-fail-row" });
      row.createSpan({ cls: "vns-fav-fail-name", text: f.title || f.id || "" });
      row.createSpan({ cls: "vns-fav-fail-msg", text: f.msg || "" });
    }
  }

  /** 重试失败项：把失败 id 放回选中集，再跑一遍批量 */
  async retryFailed() {
    if (this.busy || !this.failed || !this.failed.length) return;
    const ids = new Set(this.failed.map((f) => f.id).filter(Boolean));
    this.failed = null;
    if (!ids.size) { this.renderFailed(); return; }
    this.selected = new Set([...this.selected, ...ids]);
    this.renderFailed();
    await this.generateSelected();
  }
}

/* ============================ 我的收藏：统一入口（抖音 / B站 平台切换） ============================ */

class FavHubModal extends Modal {
  constructor(app, plugin, platform) {
    super(app);
    this.plugin = plugin;
    this.platform = platform || "douyin";
  }

  onOpen() {
    try { this.titleEl.setText("我的收藏"); } catch (e) { /* ignore */ }
    const c = this.contentEl;
    c.empty();
    c.addClass("vns-fav-hub");
    c.createEl("p", { cls: "vns-fav-hub-desc", text: "挑一个平台，选片播放 / 生成笔记。" });
    const tabs = c.createDiv({ cls: "vns-fav-hub-tabs" });
    const mkTab = (id, label, desc) => {
      const btn = tabs.createEl("button", { cls: "vns-fav-hub-tab" });
      setIcon(btn, id === "bili" ? "tv" : "music");
      btn.createSpan({ text: label });
      btn.title = desc;
      btn.onclick = () => this.switchTo(id);
    };
    mkTab("douyin", "抖音收藏", "抖音收藏夹：选片播放 / 生成笔记");
    mkTab("bili", "B站收藏", "B站收藏夹：选片播放 / 生成笔记");
    c.createDiv({ cls: "vns-fav-hub-tip", text: "选一个平台进入对应收藏夹；两个平台的选片互不影响" });
  }

  switchTo(platform) {
    this.plugin._favHubPlatform = platform;
    try { this.close(); } catch (e) { /* ignore */ }
    if (platform === "bili") this.plugin.openBiliFav();
    else this.plugin.openFavGallery();
  }
}

/* ------------------------------------------------------------------ */
/* B站收藏夹：卡片墙选片 → 统一播放器播放 / 一条命令生成笔记            */
/* ------------------------------------------------------------------ */
class BiliFavModal extends Modal {
  constructor(app, plugin, opts) {
    super(app);
    this.plugin = plugin;
    this.opts = opts || {};
    this.folders = [];
    this.items = [];
    this.byId = new Map();
    this.selected = new Set();
    this.done = {};
    this.query = "";
    this.sortBy = "default";
    this.folderId = String(this.opts.folderId || "");
    this.folderTitle = "";
    this.pageNo = 1;
    this.hasMore = false;
    this.total = 0;
    this.busy = false;
    this.token = 0;
  }

  async onOpen() {
    this.modalEl.addClass("vns-bili-modal");
    this.contentEl.addClass("vns-fav-view");
    this.contentEl.addClass("vns-bili-content");

    const head = this.contentEl.createDiv({ cls: "vns-fav-head" });
    const headTitle = head.createDiv({ cls: "vns-fav-head-title" });
    headTitle.createEl("h3", { text: "B站收藏" });
    this.countEl = headTitle.createSpan({ cls: "vns-fav-count", text: "载入中…" });
    // 平台切换放在标题旁（次要导航），不跟右侧的「收藏夹 / 生成笔记」抢位置
    const hubBtn = headTitle.createEl("button", { cls: "clickable-icon vns-fav-switch" });
    setIcon(hubBtn, "arrow-right-left");
    hubBtn.createSpan({ text: "抖音收藏" });
    hubBtn.title = "切换到抖音收藏";
    hubBtn.onclick = () => { try { this.close(); } catch (e) { /* ignore */ } this.plugin.openFavHub("douyin"); };
    const tools = head.createDiv({ cls: "vns-fav-tools" });
    this.folderSel = tools.createEl("select", { cls: "dropdown vns-fav-folder" });
    this.folderSel.onchange = () => {
      this.folderId = String(this.folderSel.value || "");
      this.selected.clear();
      this.token += 1;
      this.busy = false;
      this.loadPage(1, { reset: true });
    };
    this.genBtn = tools.createEl("button", { text: "生成笔记", cls: "mod-cta" });
    this.genBtn.onclick = () => {
      if (this.busyGen) { this.cancelled = true; return; }
      this.generateSelected();
    };

    const bar = this.contentEl.createDiv({ cls: "vns-fav-bar" });
    this.searchEl = bar.createEl("input", {
      cls: "vns-fav-search",
      attr: { type: "search", placeholder: "搜索标题 / UP 主…" },
    });
    let searchTimer = 0;
    this.searchEl.oninput = () => {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => { this.query = String(this.searchEl.value || "").trim().toLowerCase(); this.renderGrid(); }, 120);
    };
    this.sortSel = bar.createEl("select", { cls: "dropdown" });
    for (const [v, label] of [["default", "按收藏时间"], ["dur", "按时长"], ["play", "按播放量"], ["title", "按标题"]]) {
      this.sortSel.createEl("option", { text: label, attr: { value: v } });
    }
    this.sortSel.onchange = () => { this.sortBy = String(this.sortSel.value || "default"); this.renderGrid(); };

    this.reloadBtn = bar.createEl("button", { cls: "clickable-icon vns-fav-icon-btn", attr: { "aria-label": "刷新收藏夹列表" } });
    setIcon(this.reloadBtn, "refresh-cw");
    this.reloadBtn.title = "刷新收藏夹列表";
    this.reloadBtn.onclick = () => { this.loadFolders(true); };
    this.loginBtn = bar.createEl("button", { cls: "clickable-icon vns-fav-icon-btn", attr: { "aria-label": "B站登录" } });
    setIcon(this.loginBtn, "log-in");
    this.loginBtn.title = "B站登录（设置 → 播放与阅读）";
    this.loginBtn.onclick = () => {
      try { this.close(); } catch (e) { /* ignore */ }
      this.plugin.openSettingsTo("play");
    };

    this.gridEl = this.contentEl.createDiv({ cls: "vns-fav-grid vns-bili-grid" });

    const foot = this.contentEl.createDiv({ cls: "vns-fav-foot" });
    this.statusEl = foot.createSpan({ cls: "vns-fav-status", text: "…", attr: { role: "status", "aria-live": "polite" } });
    this.moreBtn = foot.createEl("button", { text: "加载更多" });
    this.moreBtn.onclick = () => { if (this.hasMore && !this.busy) this.loadPage(this.pageNo + 1, {}); };
    this.selAllBtn = foot.createEl("button", { text: "全选" });
    this.selAllBtn.onclick = () => {
      for (const it of this.visibleItems()) if (!it.invalid) this.selected.add(it.bvid || it.aid);
      this.renderGrid();
    };
    this.clearSelBtn = foot.createEl("button", { text: "清空" });
    this.failEl = foot.createDiv({ cls: "vns-fav-fail is-empty", attr: { role: "status", "aria-live": "polite" } });
    this.clearSelBtn.onclick = () => { this.selected.clear(); this.renderGrid(); };

    try { this.done = await this.plugin.biliFavIndex(); } catch (e) { this.done = {}; }
    await this.loadFolders(false);
  }

  onClose() { this.cancelled = true; this.contentEl.empty(); }

  setStatus(text) { if (this.statusEl) this.statusEl.textContent = String(text || ""); }

  currentFolder() { return this.folders.find((f) => f.id === this.folderId) || null; }

  async loadFolders(force) {
    this.setStatus("正在读取收藏夹列表…");
    this.token += 1;
    this.busy = false;
    this.gridEl.empty();
    this.folderSel.empty();
    try {
      const list = await this.plugin.biliFavFolders(!!force);
      this.folders = Array.isArray(list) ? list : [];
      if (!this.folders.length) {
        this.setStatus("这个账号还没有收藏夹");
        this.folderSel.createEl("option", { text: "（没有收藏夹）", attr: { value: "" } });
        return;
      }
      for (const f of this.folders) {
        this.folderSel.createEl("option", { text: `${f.title}（${f.count}）`, attr: { value: f.id } });
      }
      const known = this.folders.some((f) => f.id === this.folderId);
      if (!known) {
        // 优先停在「默认收藏夹」，否则第一个
        const def = this.folders.find((f) => /默认收藏夹/.test(f.title));
        this.folderId = (def || this.folders[0]).id;
      }
      this.folderSel.value = this.folderId;
      this.selected.clear();
      await this.loadPage(1, { reset: true });
    } catch (e) {
      const msg = (e && e.message) || String(e);
      this.setStatus(msg);
      this.gridEl.empty();
      const box = this.gridEl.createDiv({ cls: "vns-fav-empty" });
      box.createDiv({ text: msg });
      const btn = box.createEl("button", { text: "打开设置去登录 B站" });
      btn.onclick = () => { try { this.close(); } catch (e2) { /* ignore */ } this.plugin.openSettingsTo("play"); };
    }
  }

  async loadPage(pn, opts) {
    opts = opts || {};
    if (!this.folderId) return;
    if (this.busy) return;
    const tok = ++this.token;
    this.busy = true;
    this.setStatus(opts.reset ? "正在读取收藏夹…" : "正在加载更多…");
    try {
      const res = await this.plugin.biliFavPage(this.folderId, pn, 20);
      if (tok !== this.token) return;   // 换了收藏夹，晚到的结果丢弃
      this.folderTitle = res.folderTitle || ((this.currentFolder() || {}).title || "");
      this.total = res.total || 0;
      this.hasMore = !!res.hasMore;
      this.pageNo = pn;
      if (opts.reset) {
        this.items = [];
        this.byId = new Map();
      }
      for (const it of res.items) {
        const key = it.bvid || it.aid;
        if (!key || this.byId.has(key)) continue;
        this.byId.set(key, it);
        this.items.push(it);
      }
      this.countEl.textContent = `${this.items.length}${this.total ? "/" + this.total : ""} 条 · ${this.folderTitle}`;
      this.renderGrid();
      const more = this.hasMore ? "还有更多" : "已到底";
      this.setStatus(`已载入 ${this.items.length} 条（${more}）`);
    } catch (e) {
      if (tok !== this.token) return;
      this.setStatus("读取失败：" + ((e && e.message) || e));
      if (!this.items.length) {
        this.gridEl.empty();
        this.gridEl.createDiv({ cls: "vns-fav-empty", text: (e && e.message) || String(e) });
      }
    } finally {
      if (tok === this.token) {
        this.busy = false;
        if (this.moreBtn) this.moreBtn.disabled = !this.hasMore;
      }
    }
  }

  visibleItems() {
    let list = this.items.slice();
    if (this.query) {
      list = list.filter((it) => `${it.title || ""} ${it.up || ""}`.toLowerCase().includes(this.query));
    }
    if (this.sortBy === "dur") list.sort((a, b) => (b.dur || 0) - (a.dur || 0));
    if (this.sortBy === "play") list.sort((a, b) => (b.play || 0) - (a.play || 0));
    if (this.sortBy === "title") list.sort((a, b) => String(a.title || "").localeCompare(String(b.title || ""), "zh"));
    return list;
  }

  renderGrid() {
    if (!this.gridEl) return;
    const list = this.visibleItems();
    this.gridEl.empty();
    if (!list.length) {
      this.gridEl.createDiv({ cls: "vns-fav-empty", text: this.items.length ? "没有符合筛选条件的收藏——清空搜索词，或把排序切回「按收藏时间」" : "这个收藏夹是空的" });
    }
    for (const item of list) {
      const key = item.bvid || item.aid;
      const doneRec = item.bvid ? this.done[item.bvid] : null;
      const card = this.gridEl.createDiv({ cls: "vns-fav-card" });
      if (key) card.dataset.vnsKey = String(key);
      if (this.selected.has(key)) card.addClass("is-selected");
      if (doneRec) card.addClass("is-done");
      if (item.invalid) card.addClass("is-invalid");

      const thumb = card.createDiv({ cls: "vns-fav-thumb" });
      if (item.cover) {
        const img = thumb.createEl("img");
        img.src = item.cover;
        img.loading = "lazy";
        img.referrerPolicy = "no-referrer";
        img.alt = "";
        img.onerror = () => { thumb.addClass("is-broken"); };
      }
      if (item.dur) thumb.createDiv({ cls: "vns-fav-dur", text: fmtTime(item.dur) });
      if (item.invalid) thumb.createDiv({ cls: "vns-fav-tagtype", text: "失效" });
      else if (item.audio) thumb.createDiv({ cls: "vns-fav-tagtype", text: "音频" });
      else if (item.page > 1) thumb.createDiv({ cls: "vns-fav-tagtype", text: `${item.page}P` });
      if (doneRec) thumb.createDiv({ cls: "vns-fav-donetag", text: "已生成" });
      const check = thumb.createEl("input", { cls: "vns-fav-check", attr: { type: "checkbox" } });
      check.checked = this.selected.has(key);
      check.title = "选中这条（可批量生成笔记）";
      check.onclick = (ev) => {
        ev.stopPropagation();
        if (check.checked) this.selected.add(key); else this.selected.delete(key);
        card.toggleClass("is-selected", check.checked);
        this.updateSelInfo();
      };
      thumb.onclick = (ev) => {
        if (ev.target === check) return;
        if (item.invalid) { new Notice("这条收藏在 B站 已经失效了", 4000); return; }
        this.playItem(item);
      };

      const body = card.createDiv({ cls: "vns-fav-body" });
      const titleEl = body.createDiv({ cls: "vns-fav-title", text: item.title });
      titleEl.title = item.title;
      titleEl.tabIndex = 0;
      titleEl.setAttribute("role", "button");
      titleEl.setAttribute("aria-label", `播放：${item.title}`);
      const playByTitle = () => {
        if (item.invalid) { new Notice("这条收藏在 B站 已经失效了", 4000); return; }
        this.playItem(item);
      };
      titleEl.onclick = playByTitle;
      titleEl.onkeydown = (ev) => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); playByTitle(); } };
      const meta = body.createDiv({ cls: "vns-fav-meta-line" });
      meta.createSpan({ cls: "vns-fav-author", text: item.up || "未知 UP 主" });
      if (item.playText || item.play) {
        meta.createSpan({ cls: "vns-fav-stat", text: `${item.playText || item.play} 播放` });
      }
      const actions = body.createDiv({ cls: "vns-fav-card-actions" });
      const playBtn = actions.createEl("button", { text: "播放", cls: "is-accent" });
      playBtn.disabled = !!item.invalid;
      playBtn.onclick = () => this.playItem(item);
      if (doneRec) {
        const openBtn = actions.createEl("button", { text: "打开笔记", cls: "is-ghost" });
        openBtn.onclick = () => { this.app.workspace.openLinkText(doneRec.p, "", false); };
      } else {
        const noteBtn = actions.createEl("button", { text: "生成笔记", cls: "is-ghost" });
        noteBtn.onclick = () => this.makeNote(item, noteBtn);
      }
    }
    this.updateSelInfo();
  }

  updateSelInfo() {
    if (!this.genBtn) return;
    if (this.busyGen) {
      // 生成中：按钮变成「停止」，随时能中断这批任务
      this.genBtn.textContent = "停止生成";
      this.genBtn.disabled = false;
      return;
    }
    const n = this.selected.size;
    this.genBtn.textContent = n ? `生成笔记（${n}）` : "生成笔记";
    this.genBtn.disabled = !n;
  }

  async playItem(item) {
    if (!item || !item.url) { new Notice("这条没有可播放的链接", 4000); return; }
    try {
      this.plugin.recordHabit && this.plugin.recordHabit("bili-fav-play");
      await this.plugin.playVideoUrl(item.url);
    } catch (e) {
      new Notice("播放失败：" + ((e && e.message) || e), 6000);
    }
  }

  /** 单条生成成功后只更新那一张卡，不整墙重建（几百条收藏时重建会重载全部封面并丢失滚动位置） */
  refreshCardDone(key) {
    if (!this.gridEl || !key) return;
    const card = this.gridEl.querySelector(`.vns-fav-card[data-vns-key="${String(key).replace(/"/g, "")}"]`);
    if (!card) { this.renderGrid(); return; }
    card.addClass("is-done");
    card.removeClass("is-selected");
    if (!card.querySelector(".vns-fav-donetag")) {
      const body = card.querySelector(".vns-fav-body") || card;
      body.createDiv({ cls: "vns-fav-donetag", text: "已生成" });
    }
  }

  async makeNote(item, btn) {
    if (!item || item.invalid) return;
    const label = btn ? btn.textContent : "";
    if (btn) { btn.disabled = true; btn.textContent = "生成中…"; }
    this.setStatus(`正在生成笔记：${String(item.title || "").slice(0, 24)}…`);
    try {
      const file = await this.plugin.biliFavNote(item, this.folderTitle || (this.currentFolder() || {}).title || "未分类");
      if (file && item.bvid) {
        this.done[item.bvid] = { p: file.path, at: Date.now() };
        this.selected.delete(item.bvid);
        this.selected.delete(item.aid);
        new Notice(`已生成笔记：${file.path}`, 5000);
        this.refreshCardDone(item.bvid);
        this.updateSelInfo();
        this.setStatus(`已生成：${file.path}`);
      } else {
        this.setStatus("生成完成，但没有拿到笔记路径");
      }
    } catch (e) {
      const msg = (e && e.message) || String(e);
      new Notice("生成失败：" + msg, 8000);
      this.setStatus("生成失败：" + msg);
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = label || "生成笔记"; }
    }
  }

  async generateSelected() {
    const keys = [...this.selected];
    if (!keys.length) return;
    const list = keys.map((k) => this.byId.get(k)).filter((it) => it && !it.invalid);
    if (!list.length) { new Notice("选中的都是失效条目", 4000); return; }
    if (this.busyGen) return;
    this.busyGen = true;
    this.cancelled = false;
    // 按钮此刻要变成「停止生成」并保持可点，否则中途取消形同虚设
    this.updateSelInfo();
    // 生成期间锁住卡片上的按钮与复选框，否则同一个条目能被点两次并发跑
    const unlock = this.lockGrid(true);
    let ok = 0;
    const failed = [];
    try {
      let started = 0;
      // 同抖音批量：有常驻 worker 时 GPU 是串行的，可以多开一条；否则维持 2 免得爆显存
      const conc = (this.plugin._asrWorker && !this.plugin._asrWorker.dead) ? 3 : 2;
      if (this.plugin._asrWorker) this.plugin.touchAsrWorkerIdle();
      await mapLimit(list, conc, async (item) => {
        if (this.cancelled) return;
        started += 1;
        this.setStatus(`批量生成 ${started}/${list.length}：${String(item.title || "").slice(0, 20)}…`);
        try {
          const file = await this.plugin.biliFavNote(item, this.folderTitle || "未分类");
          // selected 的键既可能是 bvid 也可能是 aid，两个都清，否则计数虚高
          const doneKey = item.bvid || item.aid;
          if (file && doneKey) {
            this.done[doneKey] = { p: file.path, at: Date.now() };
            this.selected.delete(item.bvid);
            this.selected.delete(item.aid);
            ok += 1;
          }
        } catch (e) {
          const msg = (e && e.message) || String(e);
          console.debug("[vns] B站收藏批量生成失败", msg);
          failed.push({ item, msg });
        }
      });
      if (this.cancelled) this.setStatus(`已停止：已完成 ${ok} / ${list.length}`);
      this.failed = failed.length ? failed : null;
      this.renderFailed();
      this.renderGrid();
      const tail = this.cancelled ? "（已手动停止）" : "";
      this.setStatus(`批量完成${tail}：成功 ${ok} / ${list.length}${failed.length ? `，失败 ${failed.length}` : ""}`);
      if (!failed.length && ok) new Notice(`B站收藏：成功生成 ${ok} / ${list.length} 条笔记`, 6000);
    } finally {
      this.busyGen = false;
      this.cancelled = false;
      unlock();
      this.updateSelInfo();   // 内部会按 selected.size 决定 disabled，不再重复写
    }
  }

  /** 批量生成的失败清单：每条列出标题与原因，可一键重试（失败项并回选中集再跑一遍） */
  renderFailed() {
    if (!this.failEl) return;
    const list = Array.isArray(this.failed) ? this.failed : [];
    this.failEl.empty();
    this.failEl.toggleClass("is-empty", !list.length);
    if (!list.length) return;
    const head = this.failEl.createDiv({ cls: "vns-fav-fail-head" });
    head.createEl("span", { cls: "vns-fav-fail-title", text: `${list.length} 条没生成成功` });
    const retryAll = head.createEl("button", { cls: "mod-cta", text: "重试失败项" });
    retryAll.onclick = () => this.retryFailed();
    const dismiss = head.createEl("button", { text: "知道了" });
    dismiss.onclick = () => { this.failed = null; this.renderFailed(); };
    for (const f of list) {
      const row = this.failEl.createDiv({ cls: "vns-fav-fail-row" });
      row.createSpan({ cls: "vns-fav-fail-name", text: (f.item && (f.item.title || f.item.bvid)) || "" });
      row.createSpan({ cls: "vns-fav-fail-msg", text: f.msg || "" });
    }
  }

  async retryFailed() {
    if (this.busyGen) return;
    const list = Array.isArray(this.failed) ? this.failed : [];
    const keys = new Set();
    for (const f of list) {
      const it = f.item || null;
      const k = it && (it.bvid || it.aid);
      if (k && this.byId.has(k)) keys.add(k);
    }
    this.failed = null;
    this.selected = new Set(keys);
    this.renderFailed();
    if (!keys.size) { this.renderGrid(); return; }
    this.renderGrid();
    await this.generateSelected();
  }

  /**
   * 批量生成期间禁用卡片上的交互控件。
   * 不保存/恢复旧 disabled 状态：恢复时列表多半已被重建（renderGrid），新卡片默认可点即可。
   * 真正需要保持禁用态的（如失效条目）由 renderGrid 自己负责。
   */
  lockGrid(lock) {
    if (!this.gridEl) return () => {};
    const els = this.gridEl.querySelectorAll("button, input, select");
    if (lock) {
      els.forEach((el) => { el.disabled = true; });
      return () => {
        const cur = this.gridEl && this.gridEl.isConnected ? this.gridEl.querySelectorAll("button, input, select") : [];
        cur.forEach((el) => { el.disabled = false; });
      };
    }
    return () => {};
  }
}

/* ------------------------------------------------------------------ */
/* 首次使用引导：新电脑从插件市场装好后，第一眼知道能直接干什么、缺什么怎么补 */
/* ------------------------------------------------------------------ */
/* 环境体检 / 下载状态的共用渲染：设置页和「额外文件下载」窗口共用一份，
   host 是承载卡片的容器。原来这段逻辑内联在设置页里，两个窗口都要用就提出来了。 */
function renderEnvPanel(plugin, host, foldContent) {
  const card = host.createDiv({ cls: "vns-env" });
  card.createDiv({
    cls: "vns-env-intro",
    text: "这些是「可选增强」：播放、贴链接生成笔记、PDF 阅读、收藏夹（登录后）都不需要额外安装任何东西。缺哪个点后面的按钮补哪个。",
  });
  const listEl = card.createDiv({ cls: "vns-env-list" });
  const statusEl = card.createDiv({ cls: "vns-env-status", text: "检测中…" });
  // 本次窗口会话内的失败记录：装坏了的行显示「下载失败」，重新检测成功后自然消失
  const failState = {};
  // 折叠区构建器：row.id → 在折叠容器里 new Setting 的函数（由调用方传入）

  const rerender = async () => {
    statusEl.setText("检测中…（会短暂起子进程）");
    let rows = [];
    try { rows = await plugin.collectEnvStatus(); } catch (e) { rows = []; }
    listEl.empty();
    if (!rows.length) {
      listEl.createDiv({ cls: "vns-env-row", text: "检测失败，点下面「重新检测」再试一次" });
      statusEl.setText("");
      return;
    }
    for (const row of rows) {
      const failed = !!failState[row.id];
      const cls = failed ? "is-bad" : (row.ok ? "is-ok" : (row.optional ? "is-warn" : "is-bad"));
      const el = listEl.createDiv({ cls: `vns-env-row ${cls}` });
      el.createSpan({ cls: "vns-env-dot" });
      const main = el.createDiv({ cls: "vns-env-main" });
      const nameEl = main.createDiv({ cls: "vns-env-name" });
      nameEl.createSpan({ text: row.name });
      // 名称后的折叠箭头（与名称同行）：展开 = 把相关设置项移进来；再点收起
      const buildFold = foldContent && foldContent[row.id];
      let foldEl = null, foldBuilt = false;
      if (buildFold) {
        // 折叠开关：span + role=button + tabIndex（键盘可达），展开状态同步给读屏
        const chev = nameEl.createSpan({ cls: "vns-env-fold-btn" });
        chev.setAttribute("role", "button");
        chev.tabIndex = 0;
        chev.setAttribute("aria-expanded", "false");
        chev.setAttribute("aria-label", "展开相关设置");
        try { setIcon(chev, "chevron-down"); } catch (e) { chev.setText("▾"); }
        foldEl = document.createElement("div");
        foldEl.className = "vns-env-fold";
        foldEl.style.display = "none";
        el.insertAdjacentElement("afterend", foldEl);
        const toggleFold = () => {
          if (!foldBuilt) { buildFold(foldEl); foldBuilt = true; }   // 首次展开就地构建相关设置项
          const open = foldEl.classList.toggle("is-open");
          foldEl.style.display = open ? "" : "none";
          el.toggleClass("is-open", open);
          chev.setAttribute("aria-expanded", open ? "true" : "false");
          chev.setAttribute("aria-label", open ? "收起相关设置" : "展开相关设置");
        };
        chev.onclick = toggleFold;
        chev.onkeydown = (ev) => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); toggleFold(); } };
      }
      // 红框位：解释这行是干嘛的小字；没装好时下面再补一行具体的指引/原因
      main.createDiv({ cls: "vns-env-detail", text: row.desc || "" });
      if (!row.ok && row.detail) main.createDiv({ cls: "vns-env-guide", text: row.detail });
      const acts = el.createDiv({ cls: "vns-env-actions" });
      // 蓝框位：安装状态徽标（已安装 / 未安装 / 下载失败）；版本号等细节收进悬停提示。
      // 语义不同的行用配套说法：模型=已下载、账号=已登录、模型路由=已配置
      const okText = { model: "已下载", accounts: "已登录", llm: "已配置" }[row.id] || "已安装";
      const noText = { model: "未下载", accounts: "未登录", llm: "未配置" }[row.id] || "未安装";
      const chip = acts.createSpan({
        cls: failed ? "vns-env-chip is-bad" : (row.ok ? "vns-env-chip is-ok" : "vns-env-chip"),
        text: failed ? "下载失败" : (row.ok ? okText : noText),
      });
      if (row.detail) chip.setAttribute("title", row.detail);
      const mkAct = (label, cta, fn) => {
        const b = acts.createEl("button", { cls: cta ? "mod-cta" : "", text: label });
        b.onclick = async () => {
          b.disabled = true;
          try { await fn(); }
          catch (e) { failState[row.id] = true; await rerender(); new Notice(`操作失败：${(e && e.message) || e}`, 12000); }
          finally { b.disabled = false; }
        };
      };
      if (row.id === "model" && !row.ok) {
        mkAct("下载模型", true, async () => {
          new VoiceModelSetupModal(plugin.app, plugin, { onDone: () => rerender() }).open();
        });
      }
      if ((row.id === "faster-whisper" || row.id === "opencc") && !row.ok) {
        mkAct("安装依赖", true, async () => {
          const n = new Notice("正在安装 faster-whisper + opencc…（1–3 分钟）", 0);
          try {
            await plugin.installAsrDeps(false);
            plugin._asrDepsCheck = null;
          } finally { try { n.hide(); } catch (e) { /* ignore */ } }
          await rerender();
        });
      }
      if (row.id === "ytdlp" && (!row.ok || failed)) {
        mkAct("尝试安装", true, async () => {
          const n = new Notice("正在用 pip 安装/更新 yt-dlp…（约 1 分钟）", 0);
          try {
            const out = await plugin.installAsrDeps(false, { ytDlpOnly: true });
            if (out) new Notice(String(out).slice(-300), 9000);
          } finally { try { n.hide(); } catch (e) { /* ignore */ } }
          await rerender();
        });
      }
      if (row.id === "llm" && !row.ok) mkAct("去配置", true, () => plugin.openSettingsTo("api"));
      if (row.id === "python" && !row.ok) mkAct("填 Python 路径", false, () => plugin.openSettingsTo("asr"));
      if (row.id === "accounts" && !row.ok) {
        mkAct("B站登录", true, () => { try { plugin.openSettingsTo("play"); } catch (e) { /* ignore */ } });
        mkAct("抖音登录", true, () => plugin.openFavSync());
      }
    }
    const missing = rows.filter((r) => !r.ok && !r.optional).length;
    statusEl.setText(missing
      ? `检测完成：${missing} 项必需组件缺失（其余缺的只是可选增强）`
      : "检测完成：必需组件都就位");
  };

  const btn = card.createEl("button", { text: "重新检测" });
  btn.onclick = async () => {
    btn.disabled = true;
    btn.textContent = "检测中…";
    plugin._asrDepsCheck = null;
    try { await rerender(); } finally { btn.disabled = false; btn.textContent = "重新检测"; }
  };
  // 这个面板只在小窗口里用（用户是主动点开的），直接开探；设置页不再内联它
  Promise.resolve().then(() => rerender()).catch(() => {});
  return { rerender, statusEl };
}

class VnsWelcomeModal extends Modal {
  constructor(app, plugin) {
    super(app);
    this.plugin = plugin;
  }

  async onOpen() {
    this.modalEl.addClass("vns-welcome-modal");
    const c = this.contentEl;
    c.addClass("vns-welcome");
    c.createEl("h2", { cls: "vns-welcome-title", text: "Video Note Studio 装好了" });
    c.createDiv({
      cls: "vns-welcome-lead",
      text: "下面这些不用装任何东西就能用；需要额外下载的（转录、抓字幕）是可选的，缺了也不影响主流程。",
    });

    const list = c.createDiv({ cls: "vns-welcome-list" });
    const item = (icon, title, desc) => {
      const row = list.createDiv({ cls: "vns-welcome-item" });
      const ic = row.createDiv({ cls: "vns-welcome-icon" });
      try { obsidian.setIcon(ic, icon); } catch (e) { ic.setText("•"); }
      const body = row.createDiv({ cls: "vns-welcome-body" });
      body.createDiv({ cls: "vns-welcome-item-title", text: title });
      body.createDiv({ cls: "vns-welcome-item-desc", text: desc });
      return body;
    };
    item("play-circle", "贴个链接就能看", "命令面板搜「贴链接生成笔记」，或点左侧 play-circle 图标；B站 / 抖音 / 公众号 / 网页都行。");
    item("bookmark", "我的收藏（抖音 / B站）", "点左侧书签图标。要先在设置里扫码登录对应平台，登录后才能读你的收藏夹。");
    item("file-text", "本地视频 / PDF / 文档", "播放器顶栏直接填磁盘路径（如 C:\\docs\\a.pdf）。PDF 支持拖选复制、复制本页/全文，扫描件可 OCR。");

    const envBox = c.createDiv({ cls: "vns-welcome-env" });
    envBox.createDiv({ cls: "vns-welcome-env-title", text: "额外文件" });
    const envLine = envBox.createDiv({ cls: "vns-welcome-env-line", text: "正在检查…" });
    this.plugin.collectEnvStatus().then((rows) => {
      const need = rows.filter((r) => !r.ok && !r.optional);
      const opt = rows.filter((r) => !r.ok && r.optional);
      if (!rows.length) { envLine.setText("暂时没检测到结果，可以到设置里点「重新检测」"); return; }
      envLine.setText(
        need.length
          ? `必需组件 ${need.length} 项缺失：${need.map((r) => r.name).join("、")}（设置 → 转录与环境 → 下载中心 里一键补）`
          : `必需组件都就位${opt.length ? `；可选增强还差 ${opt.map((r) => r.name).join("、")}` : ""}`
      );
    }).catch(() => { envLine.setText("检查失败，可到设置 → 转录与环境 → 下载中心 里重试"); });

    const actions = c.createDiv({ cls: "vns-welcome-actions" });
    const env = actions.createEl("button", { cls: "mod-cta", text: "打开下载中心" });
    env.onclick = () => { this.close(); this.plugin.openSettingsTo("asr"); };
    const settingsBtn = actions.createEl("button", { text: "打开插件设置" });
    settingsBtn.onclick = () => { this.close(); this.plugin.openSettingsTo("note"); };
    const done = actions.createEl("button", { text: "开始用" });
    done.onclick = () => this.close();
  }

  onClose() {
    this.contentEl.empty();
    try {
      this.plugin.settings.onboarded = true;
      this.plugin.saveSettings();
    } catch (e) { /* ignore */ }
  }
}

class VnsSettingTab extends PluginSettingTab {
  constructor(app, plugin) {
    super(app, plugin);
    this.plugin = plugin;
    this._rendered = false;   // 本次打开设置页期间已经画过一次
    this._jump = false;       // 下一次 display() 来自外部跳转：要滚到目标分区，不沿用旧位置
  }

  /** 外部跳转（「去登录 B站」/「反馈邮箱」）用：切到某个分区并重画 */
  setSection(sec) {
    this._setSec = String(sec || "basic");
    this._jump = true;
    this._jumpOpenBili = this._setSec === "play";   // 「去登录 B站」跳过来：把 B站条目展开
    this.display();
  }

  /** 离开设置页：下次打开从头开始（或滚到 _setSec），不沿用上次的滚动位置，平台展开区回到默认收起 */
  hide() { this._rendered = false; this._platformOpen = null; }

  /**
   * display() 整页重画会丢掉滚动位置：先记下滚动容器与 scrollTop，画完再写回。
   * 设置页的滚动发生在 containerEl 的祖先上（.vertical-tab-content），所以往上找。
   */
  captureScroll() {
    const saved = [];
    let el = this.containerEl;
    while (el && el.parentElement) {
      if (el.scrollHeight > el.clientHeight + 1) saved.push([el, el.scrollTop]);
      el = el.parentElement;
    }
    return saved;
  }

  restoreScroll(saved) {
    const apply = () => { for (const [el, top] of saved) { try { el.scrollTop = top; } catch (e) { /* ignore */ } } };
    apply();
    setTimeout(apply, 0);   // 布局稳定后再补一次，避免内容高度变化把位置冲掉
  }

  /** 登录态一行概要（设置页顶层条目的说明文字） */
  biliLoginSummary() {
    const u = this.plugin.settings.biliUser;
    return this.plugin.hasBiliLogin()
      ? `已登录${u && u.uname ? `：${u.uname}` : ""}；视频使用账号可用清晰度`
      : "未登录；扫码后 B站播放器使用你的账号可用清晰度";
  }
  douyinLoginSummary() {
    let info = "";
    try { info = this.plugin.douyinCookieHeader() ? this.plugin.douyinCookieInfo() : ""; } catch (e) { /* ignore */ }
    return info ? `已有 Cookie（${info}）；过期或换号后重新抓取` : "还没有 Cookie；点「重新抓取」在窗口里登录后自动收";
  }

  /**
   * 平台条目的展开区：顶层一行只显示登录状态概要，其余平台选项都收在这一行正下方的展开区里（默认收起）。
   * 与「收件箱目录」展开区同一套结构（与该行同级、紧跟其后），行内的 flex 不会把展开区拉到右边。
   * 返回 { fold, mount, setOpen, count }：mount 是展开区容器（dataset.sec 已设），后续 new Setting(mount) 的行都落在展开区里。
   */
  mountPlatformFold(rowEl, groupEl, secId, btnCtl, label, onToggle) {
    const fold = groupEl.createEl("div", { cls: "vns-env-fold vns-platform-fold" });
    fold.dataset.sec = secId;
    if (rowEl.parentElement === groupEl) {
      if (typeof rowEl.insertAdjacentElement === "function") rowEl.insertAdjacentElement("afterend", fold);
      else if (typeof groupEl.insertAfter === "function") groupEl.insertAfter(fold, rowEl);
      else if (rowEl.nextSibling) groupEl.insertBefore(fold, rowEl.nextSibling);
    }
    fold.style.display = "none";
    const setOpen = (open) => {
      fold.classList.toggle("is-open", open);
      fold.style.display = open ? "" : "none";
      rowEl.toggleClass("is-open", open);
      btn.setAttribute("aria-expanded", open ? "true" : "false");
      btn.setAttribute("aria-label", open ? `收起${label}` : `展开${label}`);
      try { if (onToggle) onToggle(open); } catch (e) { /* ignore */ }
    };
    const btn = btnCtl.createSpan({ cls: "vns-env-fold-btn vns-platform-fold-btn" });
    btn.setAttribute("role", "button");
    btn.tabIndex = 0;
    btn.setAttribute("aria-expanded", "false");
    btn.setAttribute("aria-label", `展开${label}`);
    try { setIcon(btn, "chevron-down"); } catch (e) { btn.setText("▾"); }
    btn.onclick = () => setOpen(!fold.classList.contains("is-open"));
    btn.onkeydown = (ev) => {
      if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); setOpen(!fold.classList.contains("is-open")); }
    };
    btn.createSpan({ cls: "vns-inbox-fold-label", text: label });
    const count = btn.createSpan({ cls: "vns-inbox-fold-count" });
    if (typeof btnCtl.insertBefore === "function" && btnCtl.firstChild) btnCtl.insertBefore(btn, btnCtl.firstChild);
    return { fold, mount: fold, setOpen, count };
  }

display() {
    const { containerEl } = this;
    // 页面内的重画（改了开关、切了路由）要原地不动；外部跳转 / 首次打开才滚到目标分区
    const keepScroll = (this._rendered && !this._jump) ? this.captureScroll() : null;
    containerEl.empty();
    containerEl.addClass("vns-settings");
    const s = this.plugin.settings;

    // ---------- 顶部：标题 / 分区导航 / 搜索 ----------
    // 分区图标用 lucide（与 Obsidian 设置页左侧栏一致），避免一排同权重药丸按钮挤成两行
    // 分区按「用户想做什么」分，不按代码模块分：
    //   笔记 = 存哪 + 怎么生成；播放 = 播放器行为 + 视频源 + PDF/阅读器；
    //   转录 = 字幕/Whisper + 额外文件下载（体检探测的全是转录依赖，本来就该在一起）；
    //   支持 = 反馈 + 使用统计。
    // 分区内再用 h4 子标题分组，避免一个分区里十几项平铺。
    const SECTIONS = [
      ["note", "笔记", "notebook-pen"],
      ["play", "播放与阅读", "play-circle"],
      ["asr", "转录与环境", "mic"],
      ["api", "模型 API", "cpu"],
      ["help", "支持与反馈", "life-buoy"],
    ];
    // 旧分区 id → 新分区 id：openSettingsTo() 的历史调用点还在用旧名字
    const SECTION_ALIAS = {
      basic: "note", gen: "note",
      video: "play", reader: "play",
      env: "asr", whisper: "asr",
      fav: "play",   // 收藏夹分区已并进「播放与阅读 → 平台」窗口
      support: "help",
    };
    if (SECTION_ALIAS[this._setSec]) this._setSec = SECTION_ALIAS[this._setSec];
    if (!SECTIONS.some(([id]) => id === this._setSec)) this._setSec = "note";

    const head = containerEl.createDiv({ cls: "vns-set-head" });
    const headRow = head.createDiv({ cls: "vns-set-head-row" });
    headRow.createEl("h2", { text: "Video Note Studio" });
    const ver = (this.plugin.manifest && this.plugin.manifest.version) || "";
    if (ver) headRow.createSpan({ cls: "vns-set-version", text: `v${ver}` });

    // 单栏：不设侧栏，六个分区纵向排布，顶部直接进入第一分区。
    // 外部跳转（openSettingsTo）不再切分区，改为滚动定位（见 scrollToSection）。

    const body = containerEl.createDiv({ cls: "vns-set-body" });

    // 说明文案全部保留（含路径、登录态这类「哪里找、什么状态」的信息）。
    // 旧的 KEEP_DESC + stripDescs() 曾把不含特定关键词的说明整块删掉，设置项因此失去解释。

    const sections = {};
    for (const [id, title, icon] of SECTIONS) {
      const el = body.createDiv({ cls: "vns-set-section" });
      el.dataset.sec = id;
      const h3 = el.createDiv({ cls: "vns-set-section-head" });
      // 分区标题 = lucide 图标 + 文字：图标只是辅助，标题文字已经说明了分区
      const ic = h3.createSpan({ cls: "vns-set-section-icon" });
      try { setIcon(ic, icon); } catch (e) { /* 图标缺失不影响标题 */ }
      ic.setAttribute("aria-hidden", "true");
      h3.createEl("h3", { text: title });
      sections[id] = el;
    }
    /** 外部跳转（openSettingsTo）与重渲染回位用：滚到某个分区顶部 */
    const scrollToSection = (id) => {
      const el = sections[id];
      if (el && typeof el.scrollIntoView === "function") {
        try { el.scrollIntoView({ block: "start", behavior: "smooth" }); } catch (e) { /* ignore */ }
      }
    };


    // 分区标题右侧的小徽标：该分区设置项数量。
    // 数量要等整页画完才准，所以轮询到稳定为止（最多 3s）。
    let _badgeTimer = 0, _badgeTries = 0, _badgePrev = "";
    const paintBadges = () => {
      const sig = SECTIONS.map(([sid]) => sections[sid].querySelectorAll(".setting-item").length).join(",");
      for (const [sid] of SECTIONS) {
        const n = sections[sid].querySelectorAll(".setting-item").length;
        const headEl = sections[sid].querySelector(".vns-set-section-head");
        if (!headEl) continue;
        let badge = headEl.querySelector(".vns-set-section-count");
        if (!badge) badge = headEl.createSpan({ cls: "vns-set-section-count" });
        if (n) badge.setText(String(n)); else badge.setText("");
      }
      _badgeTries += 1;
      if (_badgeTries < 15 && sig !== _badgePrev) { _badgePrev = sig; _badgeTimer = setTimeout(paintBadges, 200); }
    };
    paintBadges();

    // 从 openSettingsTo() 进来（或首次打开）时滚到当前分区；
    // 页面内重画沿用原来的滚动位置（见 display() 末尾），普通打开时 note 在最顶上，不必滚。
    if (!keepScroll && this._setSec && this._setSec !== "note") {
      setTimeout(() => scrollToSection(this._setSec), 0);
    }

    // ---------- 分区容器与公共构件 ----------
    /** 当前挂载点：sub() 之后为该组的卡片容器（选项进同一块背景框） */
    let mount = null;
    const sec = (id) => (mount && mount.dataset && mount.dataset.sec === id) ? mount : sections[id];
    /**
     * 分区内的分组：一块卡片容器。不再画小标题（用户要求去掉这一层，靠分区标题 + 行名认路），
     * desc 仍保留，作为卡片上方的一句说明。
     * opts.fold = 低频项收进 <details>，默认收起；此时 summary 是开关本身，不是标题。
     * 返回的 el 上挂了 foldEl（details 元素），给「展开后才干活」的组用。
     */
    const subGroups = {};
    const sub = (id, title, desc, opts) => {
      // 一个分区共用一块大卡：sub 只往里追加内容，不再各自开卡
      let host = subGroups[id];
      if (!host) {
        host = sections[id].createDiv({ cls: "vns-set-group" });
        host.dataset.sec = id;
        subGroups[id] = host;
      }
      if (opts && opts.fold) {
        // 低频项收进卡内折叠区块：summary 行 = 向下箭头 + 标题，展开时箭头旋转
        const foldEl = host.createEl("details", { cls: "vns-set-fold" });
        const sum = foldEl.createEl("summary", { cls: "vns-set-fold-toggle" });
        // 箭头只留右侧一枚（CSS ::after），不在标题前再画一个
        sum.createSpan({ text: title || "更多" });
        host = foldEl.createDiv({ cls: "vns-set-fold-body" });
        host.dataset.sec = id;   // sec(id) 按 mount.dataset.sec 认容器，折叠体里的行要挂进折叠体
        if (desc) host.createDiv({ cls: "vns-set-group-desc", text: desc });
      } else if (desc) {
        host.createDiv({ cls: "vns-set-group-desc", text: desc });
      }
      mount = host;
      return host;
    };
    /** 一条设置对应的 DOM 行（Obsidian 是 settingEl；测试桩只有 controlEl） */
    const rowEl = (st) => st.settingEl || st.controlEl;
    /** 条件显示：cond() 为假时整行隐藏（只切 class，不重渲染、不丢滚动位置） */
    const hideWhen = (st, cond) => {
      const paint = () => { try { rowEl(st).toggleClass("is-off", !cond()); } catch (e) { /* ignore */ } };
      paint();
      return paint;
    };
    const text = (id, name, key, desc, ph) => new Setting(sec(id)).setName(name).setDesc(desc || "")
      .addText((t) => t.setPlaceholder(ph || "").setValue(s[key] ?? "")
        .onChange(async (v) => { s[key] = v.trim(); await this.plugin.saveSettings(); }));
    /**
     * 密码型字段（API Key 这类）：磁盘上存密文，界面只显示状态、不回显明文。
     * 交互：粘贴 → 保存（立即加密落盘）→ 输入框清空；清除则删掉本机密文。
     */
    const secretSetting = (id, name, key, desc) => {
      const setting = new Setting(sec(id)).setName(name).setDesc(desc || "");
      const row = setting.controlEl.createDiv({ cls: "vns-secret-row" });
      const input = row.createEl("input", {
        cls: "vns-secret-input",
        attr: { type: "password", placeholder: "粘贴 API Key（留空表示不修改）", autocomplete: "off", spellcheck: "false" },
      });
      const saveBtn = row.createEl("button", { cls: "vns-secret-btn", text: "保存" });
      const clearBtn = row.createEl("button", { cls: "vns-secret-btn", text: "清除" });
      const state = setting.descEl.createDiv({ cls: "vns-secret-state" });
      const paint = () => {
        const has = !!s[key];
        const available = !!getSafeStorage();
        state.setText(has
          ? (available ? "已保存 · 系统钥匙串加密（仅本机，不上传）" : "仅在内存中；本机钥匙串不可用，无法加密落盘")
          : "未设置");
        state.toggleClass("is-empty", !has);
      };
      paint();
      saveBtn.addEventListener("click", async () => {
        const v = input.value.trim();
        if (!v) { new Notice("先粘贴 API Key，再点「保存」"); return; }
        if (!getSafeStorage()) { new Notice("当前环境拿不到系统钥匙串（safeStorage），为安全起见不保存明文密钥", 12000); return; }
        s[key] = v;
        input.value = "";
        await this.plugin.saveSettings();
        paint();
        new Notice("已加密保存到本机（data.json 里只有密文）", 6000);
      });
      clearBtn.addEventListener("click", async () => {
        s[key] = "";
        input.value = "";
        await this.plugin.saveSettings();
        paint();
        new Notice("已清除本机保存的 API Key", 6000);
      });
    };
    const toggle = (id, name, key, desc, after) => new Setting(sec(id)).setName(name).setDesc(desc || "")
      .addToggle((t) => t.setValue(!!s[key])
        .onChange(async (v) => { s[key] = v; await this.plugin.saveSettings(); if (after) after(v); }));
    /** 固定选项下拉（Whisper 模型 / 设备 / 语言这类「不让用户手打」的字段） */
    const selectSetting = (id, name, key, desc, options, allowEmptyLabel) => new Setting(sec(id))
      .setName(name).setDesc(desc || "")
      .addDropdown((d) => {
        for (const [value, label] of options) d.addOption(value, label);
        if (allowEmptyLabel) d.addOption("", allowEmptyLabel);
        d.setValue(String(s[key] ?? "")).onChange(async (v) => { s[key] = v; await this.plugin.saveSettings(); });
      });
    // 模型下拉选择器：列表来自 magpie 网关或直连服务商的 /models，可刷新；不提供手动输入
    const modelSetting = (id, name, key, desc) => {
      const on = !!s.magpieEnabled;
      const getModels = () => (on ? (this.plugin.magpieModels || []) : (this._llmModels || []));
      const refresh = () => on
        ? this.plugin.fetchMagpieModels()
        : fetchLlmModels(s).then((m) => { this._llmModels = m; return m; });
      const setting = new Setting(sec(id)).setName(name).setDesc(desc);
      const select = setting.controlEl.createEl("select", { cls: "dropdown vns-model-select" });
      const current = s[key] || "";
      const populate = (models) => {
        select.empty();
        const list = Array.from(new Set((models || []).filter((m) => m && typeof m === "string")));
        // 还没拉到列表时给几个确定的兜底，别让用户面对一个空下拉
        if (!list.length && !on) {
          for (const m of ["deepseek-chat", "deepseek-reasoner"]) if (!list.includes(m)) list.push(m);
        }
        if (current && !list.includes(current)) list.unshift(current);
        select.createEl("option", { value: "", text: "（默认 / 不指定）" });
        if (!list.length) select.createEl("option", { value: "", text: "（点「刷新」拉取模型列表）" });
        for (const m of list) {
          const opt = select.createEl("option", { value: m, text: m });
          if (m === current) opt.selected = true;
        }
      };
      populate(getModels());
      select.addEventListener("change", async () => {
        s[key] = select.value || "";
        await this.plugin.saveSettings();
      });
      setting.addButton((b) => b.setButtonText("刷新").onClick(async () => {
        b.setDisabled(true);
        b.setButtonText("拉取中…");
        try {
          const models = await refresh();
          populate(models);
          new Notice(`拉到 ${models.length} 个模型`);
        } catch (e) { new Notice(`拉取失败：${(e && e.message) || e}`, 8000); }
        finally { b.setDisabled(false); b.setButtonText("刷新"); }
      }));
      return setting;
    };

    // ---------- ① 笔记：存放位置 + 生成方式 ----------
    sub("note", "存放位置", "");
    const noteGroup = mount;
    // 收件箱目录行加折叠箭头：所有「笔记存哪儿」的目录都收进展开区。
    // 展开区必须与该行同级、紧跟其后：放进行内会被 .setting-item 的 flex 拉到行的右侧。
    // 收件箱目录行只留标题 + 「更多目录」开关（用户要求去掉行内的输入框；inboxFolder 仍按默认 Clippings 生效）
    const inboxSetting = new Setting(sec("note")).setName("收件箱目录");
    const inboxRow = rowEl(inboxSetting);
    inboxRow.addClass("vns-dir-row");
    const inboxFold = noteGroup.createEl("div", { cls: "vns-env-fold vns-inbox-fold" });
    inboxFold.dataset.sec = "note";   // 让 sec(id) 把后续目录项挂进这个折叠区
    // 行是组的直接子元素时才挪位（真实 Obsidian）；离线测试桩没有这些方法，留在组末尾即可
    if (inboxRow.parentElement === noteGroup) {
      if (typeof inboxRow.insertAdjacentElement === "function") inboxRow.insertAdjacentElement("afterend", inboxFold);
      else if (typeof noteGroup.insertAfter === "function") noteGroup.insertAfter(inboxFold, inboxRow);
      else if (inboxRow.nextSibling) noteGroup.insertBefore(inboxFold, inboxRow.nextSibling);
    }
    inboxFold.style.display = "none";
    // 展开开关：span + role=button + tabIndex（与收藏墙标题同一套写法），Tab 能到、Enter/空格能触发、
    // 展开状态同步给读屏；行内唯一的控件就是它，展开区各行输入框右缘与它对齐
    const setInboxOpen = (open) => {
      inboxFold.classList.toggle("is-open", open);
      inboxFold.style.display = open ? "" : "none";
      inboxRow.toggleClass("is-open", open);
      inboxBtn.setAttribute("aria-expanded", open ? "true" : "false");
      inboxBtn.setAttribute("aria-label", open ? "收起更多目录" : "展开更多目录");
    };
    const inboxCtl = inboxSetting.controlEl;
    // 与「B站登录情况」的「更多设置」开关同一套样式（vns-env-fold-btn 基础类，无专属覆盖）
    const inboxBtn = inboxCtl.createSpan({ cls: "vns-env-fold-btn vns-platform-fold-btn" });
    inboxBtn.setAttribute("role", "button");
    inboxBtn.tabIndex = 0;
    inboxBtn.setAttribute("aria-expanded", "false");
    inboxBtn.setAttribute("aria-label", "展开更多目录");
    try { setIcon(inboxBtn, "chevron-down"); } catch (e) { inboxBtn.setText("▾"); }
    inboxBtn.onclick = () => setInboxOpen(!inboxFold.classList.contains("is-open"));
    inboxBtn.onkeydown = (ev) => {
      if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); setInboxOpen(!inboxFold.classList.contains("is-open")); }
    };
    inboxBtn.createSpan({ cls: "vns-inbox-fold-label", text: "更多目录" });
    const inboxCount = inboxBtn.createSpan({ cls: "vns-inbox-fold-count" });
    if (typeof inboxCtl.insertBefore === "function" && inboxCtl.firstChild) inboxCtl.insertBefore(inboxBtn, inboxCtl.firstChild);
    mount = inboxFold;   // 后续目录项挂进折叠区
    text("note", "Canvas 目录", "canvasFolder", "", "Canvas");
    text("note", "OCR 目录", "ocrFolder", "", "Clippings/OCR");
    text("note", "拆书目录", "bookFolder", "", "Books");
    text("note", "剪藏标签", "clipperTags", "", "clippings");
    // 收藏夹笔记的去向（原来散在「收藏夹」分区与「B站与抖音」窗口里）：也是笔记存哪儿，统一收到这里。
    // 这几条不用 text()：各自的清空兜底与缓存索引重读要原样保留
    new Setting(sec("note")).setName("收藏笔记目录")
      .setDesc("留空 = 库根目录，收藏夹分类名直接作为一级目录")
      .addText((t) => t.setPlaceholder("（留空 = 库根目录）").setValue(s.favFolder || "")
        .onChange(async (v) => { s.favFolder = v.trim(); await this.plugin.saveSettings(); }));
    new Setting(sec("note")).setName("B站收藏笔记目录")
      .setDesc("留空 = 跟随上面的收藏笔记目录")
      .addText((t) => t.setPlaceholder("（留空 = 跟随收藏笔记目录）").setValue(String(s.biliFavFolder || ""))
        .onChange(async (v) => { s.biliFavFolder = v.trim(); await this.plugin.saveSettings(); }));
    new Setting(sec("note")).setName("附件目录")
      .setDesc("封面、配图、视频存放在这里（重量模式会下载视频文件）")
      .addText((t) => t.setPlaceholder("抖音收藏/附件").setValue(s.favAttachFolder || "抖音收藏/附件")
        .onChange(async (v) => { s.favAttachFolder = v.trim() || "抖音收藏/附件"; await this.plugin.saveSettings(); }));
    new Setting(sec("note")).setName("缓存目录")
      .setDesc("收藏夹封面缓存放在这里；改了目录会重读索引")
      .addText((t) => t.setPlaceholder(".vns").setValue(s.favCacheDir || ".vns")
        .onChange(async (v) => {
          s.favCacheDir = (v || "").trim() || ".vns";
          this.plugin._coverIndex = null;   // 目录变了，索引要重读
          await this.plugin.saveSettings();
          this.plugin.loadCoverIndex().catch(() => {});
        }));
    // 习惯分析笔记也是一条笔记：路径一并收到这里（原来在「支持与反馈 → 使用习惯统计」）
    text("note", "习惯笔记路径", "habitNote", "「AI 分析使用习惯」生成的笔记写到哪里", "_meta/使用习惯.md");
    // 开关上的计数：展开区里实际有几行
    try {
      const n = inboxFold.querySelectorAll(".setting-item").length;
      if (n) inboxCount.setText(String(n));
    } catch (e) { /* ignore */ }
    mount = noteGroup;   // 目录项挂完，回到大卡继续后面的组

    sub("note", "生成方式", "");
    toggle("note", "生成笔记时自动摘要", "autoSummarize", "");
    selectSetting("note", "生成方式", "noteMode",
      "自动判断：探音轨、找平台字幕、必要时本地转录，没人声才读画面。也可强制一种",
      [["auto", "自动判断（推荐）"], ["transcript", "总是转录（平台字幕 / 本地 Whisper）"], ["visual", "总是读画面（视觉模型）"]]);
    // 模型只在「深度笔记」开启时才有意义，关掉就收起这两行
    let noteModelRow = null, fallbackRow = null;
    const syncNoteModels = () => {
      if (noteModelRow) hideWhen(noteModelRow, () => !!s.deepNotes);
      if (fallbackRow) hideWhen(fallbackRow, () => !!s.deepNotes);
    };
    toggle("note", "深度笔记", "deepNotes", "", syncNoteModels);
    noteModelRow = modelSetting("note", "深度笔记模型", "noteModel", "");
    fallbackRow = modelSetting("note", "备用模型", "fallbackModel", "");
    syncNoteModels();
    const cheapRow = modelSetting("note", "省钱模型（分段提炼用）", "cheapModel", "分段提炼是最简单的活，可以换个便宜模型；留空 = 和深度笔记同一个");
    toggle("note", "生成笔记时自动画 Canvas", "autoCanvas", "");
    toggle("note", "兼容 Web Clipper 剪藏", "clipperCompat", "");

    sub("note", "笔记内容", "");
    toggle("note", "笔记正文附完整逐字稿", "noteBodyTranscript", "");
    let translateRow = null;
    const syncTranslate = () => { if (translateRow) hideWhen(translateRow, () => !!s.autoTranslate); };
    toggle("note", "自动翻译为中文", "autoTranslate", "", syncTranslate);
    translateRow = selectSetting("note", "翻译目标语言", "translateTo", "",
      WHISPER_LANGS.filter(([v]) => v));
    syncTranslate();

    // 两个 10 行提示词模板：低频，收进折叠区，别挡在常用项前面
    sub("note", "自定义提示词模板", "留空或改坏都回落到内置模板", { fold: true });
    new Setting(sec("note")).setName("视频笔记提示词模板")
      .setDesc("")
      .addTextArea((t) => {
        t.inputEl.rows = 10; t.inputEl.addClass("vns-prompt-area");
        t.setValue(s.promptDeep || DEFAULT_PROMPT_DEEP_TS)
          .onChange(async (v) => { s.promptDeep = v; await this.plugin.saveSettings(); });
      });
    new Setting(sec("note")).setName("文章笔记提示词模板")
      .setDesc("")
      .addTextArea((t) => {
        t.inputEl.rows = 10; t.inputEl.addClass("vns-prompt-area");
        t.setValue(s.promptDeepArticle || DEFAULT_PROMPT_DEEP_ARTICLE)
          .onChange(async (v) => { s.promptDeepArticle = v; await this.plugin.saveSettings(); });
      });

    // ---------- ② 播放与阅读：播放器行为 + 视频源与登录 + PDF/阅读器 ----------
    sub("play", "播放器行为", "");
    toggle("play", "打开笔记时自动打开播放器", "autoOpenPlayerOnNote", "");

    // ---------- 平台：顶层只留两条登录情况，其余平台选项收进各自条目正下方的展开区（默认收起） ----------
    // 原独立小窗口（VnsHubModal）里的内容整体迁到这里；改了登录态后整页重画，顶层概要才会跟着更新
    sub("play", "平台登录", "");
    const playGroup = mount;
    const repaintRow = (st, cond) => {
      const el = st.settingEl || st.controlEl;
      const paint = () => { try { el.toggleClass("is-off", !cond()); } catch (e) { /* ignore */ } };
      paint();
      return paint;
    };
    // 展开状态要跨重画保留：改一个开关会 this.display()，不能让用户刚展开的区又收回去
    const platformOpen = this._platformOpen || (this._platformOpen = { bili: false, douyin: false });
    const rememberOpen = (key) => (open) => { platformOpen[key] = open; };
    const openIfRemembered = (h, key) => { if (platformOpen[key]) h.setOpen(true); };
    const afterLogin = () => { try { this.display(); } catch (e) { /* ignore */ } };

    /** 条目行：只显示登录状态概要，右侧是「更多设置 ⌄ N」展开开关 */
    const platformEntry = (name, descText, foldLabel, openKey) => {
      const st = new Setting(sec("play")).setName(name).setDesc(descText);
      const row = rowEl(st);
      const h = this.mountPlatformFold(row, playGroup, "play", st.controlEl, foldLabel, rememberOpen(openKey));
      return { st, row, fold: h.fold, setOpen: h.setOpen, count: h.count };
    };
    const countFold = (h) => {
      try { const n = h.fold.querySelectorAll(".setting-item").length; if (n) h.count.setText(String(n)); } catch (e) { /* ignore */ }
    };

    // ────────────────── B站登录情况 ──────────────────
    const biliH = platformEntry("B站登录情况", this.biliLoginSummary(), "更多设置", "bili");
    const bili = biliH.fold;
    new Setting(bili).setName("B站账号")
      .setDesc("")
      .addButton((b) => b.setButtonText(this.plugin.hasBiliLogin() ? "重新登录" : "扫码登录").setCta().onClick(() => {
        new BiliLoginModal(this.app, this.plugin, async () => afterLogin()).open();
      }));
    new Setting(bili).setName("B站播放")
      .setDesc("用登录的账号试取一次播放直链；失败会说原因")
      .addButton((b) => b.setButtonText("测试直链").onClick(async () => {
        b.setDisabled(true);
        try {
          new Notice(await this.plugin.diagnoseBiliStream(), 15000);
        } catch (e) { new Notice(`诊断失败：${e.message}`, 15000); }
        finally { b.setDisabled(false); }
      }));
    new Setting(bili).setName("B站使用原生播放器")
      .setDesc("关掉则用插件自己的播放器接管画面")
      .addToggle((t) => t.setValue(!!s.biliNative).onChange(async (v) => {
        s.biliNative = v;
        await this.plugin.saveSettings();
      }));
    new Setting(bili).setName("B站收藏夹")
      .setDesc("把收藏的视频批量生成笔记；读不到内容就刷新登录态")
      .addButton((b) => b.setButtonText("打开").setCta().onClick(() => this.plugin.openBiliFav()))
      .addButton((b) => b.setButtonText("刷新登录态").onClick(async () => {
        b.setDisabled(true);
        try {
          const u = await this.plugin.refreshBiliUser();
          this.plugin._biliFolders = null;
          this.plugin._biliFoldersAt = 0;
          new Notice(u ? `B站 登录态正常${u.uname ? "：" + u.uname : ""}` : "没读到 B站 登录态，请重新扫码登录", 8000);
          afterLogin();
        } catch (e) {
          new Notice(`读取失败：${(e && e.message) || e}`, 8000);
        } finally { b.setDisabled(false); }
      }));
    // 「B站收藏笔记目录」在「笔记 → 收件箱目录」展开区（与其它笔记目录放一起），这里不重复
    countFold(biliH);

    // ────────────────── 抖音登录情况 ──────────────────
    const dyH = platformEntry("抖音登录情况", this.douyinLoginSummary(), "更多设置", "douyin");
    const dy = dyH.fold;
    new Setting(dy).setName("抖音 Cookie")
      .setDesc("重新抓取会开一个窗口，登录后自动收 Cookie；过期或换号后重新抓取")
      .addButton((b) => b.setButtonText("重新抓取").setCta().onClick(async () => {
        b.setDisabled(true);
        try {
          const r = await this.plugin.probeDouyinCookies();
          new Notice(r && r.cookie ? `已抓取抖音 Cookie：${this.plugin.douyinCookieInfo()}` : "没抓到 Cookie，试试在窗口里登录一次", 8000);
          afterLogin();
        } catch (e) {
          new Notice(`抓取失败：${e.message}`, 8000);
        } finally { b.setDisabled(false); }
      }))
      .addButton((b) => b.setButtonText("清空").onClick(async () => {
        s.douyinCookieHeader = "";
        s.douyinCookieAt = 0;
        await this.plugin.saveSettings();
        afterLogin();
      }));
    let lightRow = null;
    const syncLight = () => { if (lightRow) repaintRow(lightRow, () => (s.favMode || "light") === "light"); };
    new Setting(dy).setName("同步模式")
      .setDesc("轻量 = 文案 + 封面 + 链接；重量 = 再下载视频并本地转录（更慢、占空间）")
      .addDropdown((d) => d
        .addOption("light", "轻量：文案 + 封面")
        .addOption("heavy", "重量：下载视频 + 转录")
        .setValue(s.favMode || "light")
        .onChange(async (v) => { s.favMode = v; await this.plugin.saveSettings(); syncLight(); }));
    lightRow = new Setting(dy).setName("轻量模式也转录（生成时间戳）")
      .setDesc("抖音没有字幕轨，时间戳只能靠本地转录：开启后轻量同步也会跑一次 Whisper（只下音频不下载视频）")
      .addToggle((t) => t.setValue(!!s.favLightTranscribe).onChange(async (v) => {
        s.favLightTranscribe = v;
        await this.plugin.saveSettings();
      }));
    syncLight();
    new Setting(dy).setName("转录不到人声时改读画面")
      .setDesc("只影响单条生成：转录没拿到东西且配了视觉模型时，自动改走画面笔记。批量生成不走这条（会明显变慢）")
      .addToggle((t) => t.setValue(!!s.favSmartRoute).onChange(async (v) => {
        s.favSmartRoute = v;
        await this.plugin.saveSettings();
      }));
    new Setting(dy).setName("每次同步条数")
      .setDesc("一次拉多少条；太多容易触发限流")
      .addText((t) => t.setValue(String(s.favLimit || 20))
        .onChange(async (v) => {
          s.favLimit = Math.max(1, Math.min(200, parseInt(v, 10) || 20));
          await this.plugin.saveSettings();
        }));
    new Setting(dy).setName("翻页间隔（秒）")
      .setDesc("太快容易被限流，太慢同步一页要等半天")
      .addText((t) => t.setValue(String(s.favPageDelayMin || 6))
        .onChange(async (v) => { s.favPageDelayMin = Math.max(1, parseInt(v, 10) || 6); await this.plugin.saveSettings(); }))
      .addText((t) => t.setValue(String(s.favPageDelayMax || 12))
        .onChange(async (v) => { s.favPageDelayMax = Math.max(1, parseInt(v, 10) || 12); await this.plugin.saveSettings(); }));
    let everyRow = null;
    const syncEvery = () => { if (everyRow) repaintRow(everyRow, () => !!s.favAutoSync); };
    new Setting(dy).setName("启动时自动同步")
      .setDesc("打开 Obsidian 后自动跑一次最近收藏同步")
      .addToggle((t) => t.setValue(!!s.favAutoSync).onChange(async (v) => {
        s.favAutoSync = v;
        await this.plugin.saveSettings();
        syncEvery();
      }));
    everyRow = new Setting(dy).setName("定时同步间隔（分钟）")
      .setDesc("0 = 只在启动时同步一次")
      .addText((t) => t.setValue(String(s.favEveryMin || 0))
        .onChange(async (v) => {
          s.favEveryMin = Math.max(0, Math.min(1440, parseInt(v, 10) || 0));
          await this.plugin.saveSettings();
        }));
    syncEvery();
    new Setting(dy).setName("立即同步")
      .setDesc("打开收藏同步窗口，按当前设置拉一次收藏")
      .addButton((b) => b.setButtonText("同步收藏").setCta().onClick(() => this.plugin.openFavSync()));
    // 收藏夹加速是收藏墙/收藏夹（抖音）的加速项，随收藏同步设置放在一起
    // 合并开关：一个开关同时控制「封面缓存」与「后台预取」
    new Setting(dy).setName("收藏夹加速（缓存 + 预取）")
      .setDesc("封面缓存到本地：卡片封面下载一份到缓存目录，下次打开图片秒出、不占抖音 CDN 带宽（每张约 30–150KB，最多留 600 张）；后台预取：打开收藏窗口后把最近用过的几个收藏夹第 1 页先拉进缓存，点开分类卡片秒出。关闭则两者都停，完全现读")
      .addToggle((t) => t.setValue(s.favCoverCache !== false && s.favPrefetch !== false)
        .onChange(async (v) => {
          s.favCoverCache = v;
          s.favPrefetch = v;
          await this.plugin.saveSettings();
        }));
    countFold(dyH);
    openIfRemembered(biliH, "bili");
    openIfRemembered(dyH, "douyin");
    // 外部跳转（体检「B站登录」、B站收藏夹窗口的登录按钮）进来时把 B站条目展开
    if (this._jumpOpenBili) { platformOpen.bili = true; biliH.setOpen(true); }


    toggle("play", "普通网页用内嵌浏览器打开", "webviewPages", "");

    // ---------- ④ 网盘链接（百度网盘） ----------
    // 用法与开关合在一行小字里：用户只想知道「贴链接就行」
    toggle("play", "网盘视频用插件播放器直连", "netdiskNative",
      "贴网盘分享链接（含提取码）即可：自己的分享直接在这里完整播放（倍速、拖动、时间戳、转写都可用），别人的分享改用内嵌浏览器（未登录 90 秒试看）。"
      + "也可以贴网盘在线播放时地址栏的链接，存进笔记 source；关闭则一律用内嵌浏览器里的百度播放器。");

    // ---------- ②-b PDF 与阅读器（原「阅读器」分区，仅 6 项，并入播放） ----------
    sub("play", "PDF 与阅读器", "");    new Setting(sec("play")).setName("PDF 打开方式")
      .setDesc("")
      .addDropdown((d) => d
        .addOption("embedded", "内置阅读器（推荐）")
        .addOption("copy", "复制到库内用 Obsidian 打开")
        .setValue(s.pdfEmbedded === false ? "copy" : "embedded")
        .onChange(async (v) => {
          s.pdfEmbedded = v === "embedded";
          s.pdfEmbeddedMigrated = true;   // 用户手动选过，不再自动迁移
          await this.plugin.saveSettings();
        }));
    new Setting(sec("play")).setName("PDF 色彩")
      .setDesc("")
      .addDropdown((d) => d
        .addOption("auto", "标准（景随文件 ICC）")
        .addOption("noicc", "高对比（关闭 ICC）")
        .setValue(s.pdfColor === "noicc" ? "noicc" : "auto")
        .onChange(async (v) => {
          s.pdfColor = v === "noicc" ? "noicc" : "auto";
          await this.plugin.saveSettings();
        }));
    sub("play", "阅读器", "");
    text("play", "阅读器正文字号", "readerFontSize", "", "15");
    text("play", "阅读器正文宽度", "readerWidth", "", "760");
    new Setting(sec("play")).setName("网页阅读视图")
      .setDesc("")
      .addDropdown((d) => d
        .addOption("body", "只显示正文（推荐）")
        .addOption("page", "原网页")
        .setValue(s.readerMode === "page" ? "page" : "body")
        .onChange(async (v) => { s.readerMode = v === "page" ? "page" : "body"; await this.plugin.saveSettings(); }));

    // ---------- ③ 转录与环境 ----------
    const asrGroup = sub("asr", "环境体检", "");
    // 体检面板内联回设置页：每行体检项可折叠展开，展开就地构建相关设置项
    const foldContent = {
      // yt-dlp 行：路径 + 优先字幕语言
      ytdlp: (fold) => {
        new Setting(fold).setName("yt-dlp 路径")
          .setDesc("用于抓取 B站 / YouTube 字幕；留空则不做转录")
          .addText((t) => t.setPlaceholder("yt-dlp").setValue(s.ytDlpPath || "")
            .onChange(async (v) => { s.ytDlpPath = v.trim(); await this.plugin.saveSettings(); }));
        new Setting(fold).setName("优先字幕语言")
          .setDesc("逗号分隔，按顺序尝试")
          .addText((t) => t.setPlaceholder("zh-Hans,zh-CN,zh,en").setValue(s.subsLangs || "")
            .onChange(async (v) => { s.subsLangs = v.trim(); await this.plugin.saveSettings(); }));
      },
      // faster-whisper 行：转录开关 + 转录语言 + 设备 + 热词
      "faster-whisper": (fold) => {
        new Setting(fold).setName("没有字幕时用本地 Whisper 转录")
          .setDesc("调用插件内置的 asr_bridge.py，需要本机已装 Python + faster-whisper")
          .addToggle((t) => t.setValue(s.asrEnabled !== false)
            .onChange(async (v) => { s.asrEnabled = v; await this.plugin.saveSettings(); }));
        new Setting(fold).setName("转录语言")
          .setDesc("留空自动检测；指定 zh / en 更快更稳")
          .addDropdown((d) => { for (const [v, l] of WHISPER_LANGS) d.addOption(v, l); d.setValue(String(s.asrLanguage || "")); d.onChange(async (v) => { s.asrLanguage = v; await this.plugin.saveSettings(); }); });
        new Setting(fold).setName("Whisper 设备")
          .setDesc("有 NVIDIA 显卡选 GPU（需装 CUDA 运行库）；出问题就切回 CPU")
          .addDropdown((d) => { for (const [v, l] of WHISPER_DEVICES) d.addOption(v, l); d.setValue(String(s.asrDevice || "auto")); d.onChange(async (v) => { s.asrDevice = v; await this.plugin.saveSettings(); }); });
        new Setting(fold).setName("语音识别热词／术语表")
          .setDesc("用顿号隔开，作为 initial_prompt 提高专有名词准确率")
          .addTextArea((t) => { t.inputEl.rows = 2; t.inputEl.addClass("vns-prompt-area"); t.setValue(String(s.asrGlossary || "").replace(/\s*\n+\s*/g, "、")); t.onChange(async (v) => { s.asrGlossary = v; await this.plugin.saveSettings(); }); });
      },
      // Python 行：解释器路径
      python: (fold) => {
        new Setting(fold).setName("Python 路径")
          .setDesc("运行 asr_bridge.py 的 Python 解释器")
          .addText((t) => t.setPlaceholder("python").setValue(s.pythonPath || "")
            .onChange(async (v) => { s.pythonPath = v.trim(); await this.plugin.saveSettings(); }));
      },
      // Whisper 模型行：模型选择 + 存放目录
      model: (fold) => {
        new Setting(fold).setName("Whisper 模型")
          .setDesc("越大越准也越慢；中文长视频推荐 small / medium，有 GPU 再上 large-v3")
          .addDropdown((d) => { for (const [v, l] of WHISPER_MODELS) d.addOption(v, l); d.setValue(String(s.asrModel || "small")); d.onChange(async (v) => { s.asrModel = v; await this.plugin.saveSettings(); }); });
        new Setting(fold).setName("模型存放目录")
          .setDesc("留空 = 用户目录下 .vns/models；手动放好权重后转录直接用")
          .addText((t) => t.setPlaceholder("").setValue(s.modelDir || "")
            .onChange(async (v) => { s.modelDir = v.trim(); await this.plugin.saveSettings(); }));
      },
      // PDF 行：引擎包地址
      pdfjs: (fold) => {
        new Setting(fold).setName("PDF 引擎包地址")
          .setDesc("留空时依次找：插件目录里的 pdfjs.pack → 这个地址 → npm 镜像")
          .addText((t) => t
            .setValue(s.pdfPackUrl || ("https://registry.npmmirror.com/" + PDFJS_NPM_TARBALL))
            .onChange(async (v) => { s.pdfPackUrl = v.trim(); await this.plugin.saveSettings(); }))
          .addButton((b) => b.setButtonText("现在下载").onClick(async () => {
            b.setDisabled(true);
            try {
              await this.plugin.ensurePdfjsFiles();
              new Notice("PDF 引擎已就绪", 4000);
            } catch (e) {
              new Notice(`PDF 引擎获取失败：${(e && e.message) || e}`, 12000);
            } finally { b.setDisabled(false); }
          }));
      },
      // 模型路由行：magpie 地址
      llm: (fold) => {
        new Setting(fold).setName("magpie 地址")
          .setDesc("本机 magpie 网关的 OpenAI 兼容入口")
          .addText((t) => t.setValue(s.magpieBaseUrl || "http://127.0.0.1:3425/v1")
            .onChange(async (v) => { s.magpieBaseUrl = v.trim(); await this.plugin.saveSettings(); }));
      },
    };
    renderEnvPanel(this.plugin, asrGroup, foldContent);
    sub("asr", "转录后校对", "");
    let proofModelRow = null;
    const syncProof = () => { if (proofModelRow) hideWhen(proofModelRow, () => !!s.asrProofread); };
    toggle("asr", "转录后用模型校对错别字", "asrProofread", "", syncProof);
    toggle("asr", "校对全部段落", "asrProofreadAll",
      "默认只校对转录时拿不准的段（省 token）；打开后每一段都送模型校对");
    toggle("asr", "常驻转录进程（第二次起更快）", "asrWorker",
      "让 Whisper 模型留在内存里，之后每次生成少等 10–35 秒；代价是占 2–3 GB 显存，空闲 10 分钟自动退出");
    sub("asr", "本地字幕 OCR", "不花 token 的抄字幕方式；装不上会自动退回视觉模型");
    toggle("asr", "字幕转写优先用本地 OCR", "localOcr",
      "本地读画面里的字幕文字，0 token、不联网；关掉则一律用视觉模型");
    new Setting(sec("asr")).setName("本地 OCR 环境")
      .setDesc("检测/安装 rapidocr-onnxruntime（约 60–80 MB，装在本机 Python 里）")
      .addButton((b) => b.setButtonText("检测").onClick(async () => {
        b.setDisabled(true);
        try {
          this.plugin._localOcrOk = undefined;
          const ok = await this.plugin.localOcrReady();
          new Notice(ok ? "本地 OCR 可用：字幕转写不会再花 token" : "本地 OCR 不可用：点旁边的「安装」，或继续用视觉模型", 10000);
        } finally { b.setDisabled(false); }
      }))
      .addButton((b) => b.setButtonText("安装").setCta().onClick(async () => {
        b.setDisabled(true);
        const n = new Notice("正在安装 rapidocr-onnxruntime…（约 1 分钟）", 0);
        try {
          await this.plugin.installOcrDeps();
          this.plugin._localOcrOk = undefined;
          const ok = await this.plugin.localOcrReady();
          new Notice(ok ? "装好了：字幕转写改用本地 OCR，不花 token" : "装完了但导入失败，看控制台日志", 10000);
        } catch (e) {
          new Notice(`安装失败：${(e && e.message) || e}`, 12000);
        } finally { try { n.hide(); } catch (e) { /* ignore */ } b.setDisabled(false); }
      }));
    proofModelRow = modelSetting("asr", "校对用的模型", "asrProofreadModel", "");
    syncProof();
    text("asr", "自动转录时长上限（分钟）", "favAsrMaxMin",
      "超过时长的视频不做自动转录（本地转录较慢）；GPU + large-v3 可放宽到 120", "30");
    new Setting(sec("asr")).setName("测试本地转录").setDesc("检查 Python、faster-whisper 与 asr_bridge.py 是否就位")
      .addButton((b) => b.setButtonText("运行测试").onClick(async () => {
        b.setDisabled(true);
        try { new Notice(await this.plugin.testBridge(), 12000); } finally { b.setDisabled(false); }
      }));
    // ---------- ③-b 额外文件：模型 / 依赖 / yt-dlp / PDF 引擎都收进「下载中心」小窗口 ----------
    // 设置页不再平铺下载按钮，也不再一进页面就起子进程做体检；点「管理」才探测。
    new Setting(sec("asr")).setName("首次使用引导")
      .setDesc("重新看一遍「装好了」引导和必装项清单")
      .addButton((b) => b.setButtonText("打开引导").onClick(() => new VnsWelcomeModal(this.app, this.plugin).open()));

    // ---------- ④ 收藏夹：已并入「播放与阅读 → 平台（B站 / 抖音）」窗口 ----------
    // 收藏笔记 / B站收藏笔记 / 附件 / 缓存四个目录在「笔记 → 收件箱目录」展开区（都是笔记存哪儿）；
    // 登录、同步模式、同步节奏、自动同步、立即同步、B站收藏夹、收藏夹加速都在
    // 「播放与阅读 → 平台（B站 / 抖音）」窗口里，按平台分开排。设置页不再留一个只有一项的分区。

    // ---------- ⑤ 模型 API ----------
    sub("api", "", "");   // 模型 API 的所有项共用一块卡片背景框
    new Setting(sec("api")).setName("使用 magpie 路由")
      .setDesc("")
      .addToggle((t) => t.setValue(!!s.magpieEnabled).onChange(async (v) => { s.magpieEnabled = v; await this.plugin.saveSettings(); this.display(); }));
    if (s.magpieEnabled) {
      text("api", "magpie 地址", "magpieBaseUrl", "",
        "http://127.0.0.1:3425/v1");
      // 模型选择：下拉列表 + 刷新按钮
      const modelSetting = new Setting(sec("api")).setName("magpie 模型").setDesc("");
      const select = modelSetting.controlEl.createEl("select", { cls: "dropdown vns-model-select" });
      let currentModel = s.magpieModel || "auto/deepseek-v4.1-flash";
      const cachedModels = (this.plugin.magpieModels || []);
      const populateOptions = (models) => {
        select.empty();
        for (const m of models) {
          const opt = select.createEl("option", { value: m, text: m });
          if (m === currentModel) opt.selected = true;
        }
        // 当前模型不在列表里也要能选到
        if (!models.includes(currentModel)) {
          const opt = select.createEl("option", { value: currentModel, text: currentModel });
          opt.selected = true;
        }
      };
      const fixModelIfUnknown = () => {
        if (!cachedModels.length || cachedModels.includes(currentModel)) return;
        const alt = cachedModels.find((m) => /deepseek-v4\.1-flash$/.test(m)) || cachedModels[0];
        currentModel = alt;
        s.magpieModel = alt;
        this.plugin.saveSettings();
        new Notice(`当前 magpie 模型已不在网关里，已改为 ${alt}`, 6000);
      };
      fixModelIfUnknown();
      populateOptions(cachedModels.length ? cachedModels : [currentModel]);
      select.addEventListener("change", async () => {
        s.magpieModel = select.value;
        await this.plugin.saveSettings();
      });

      modelSetting.addButton((b) => b.setButtonText("刷新").onClick(async () => {
        b.setDisabled(true);
        b.setButtonText("拉取中…");
        try {
          const models = await this.plugin.fetchMagpieModels();
          this.plugin.magpieModels = models;
          if (!models.includes(currentModel)) {
            currentModel = models.find((m) => /deepseek-v4\.1-flash$/.test(m)) || models[0] || currentModel;
            s.magpieModel = currentModel;
            await this.plugin.saveSettings();
          }
          populateOptions(models);
          new Notice(`拉到 ${models.length} 个模型`);
        } catch (e) { new Notice(`拉取失败：${e.message}`, 8000); }
        finally { b.setDisabled(false); b.setButtonText("刷新"); }
      }));
    } else {
      sub("api", "直连模型服务（OpenAI 兼容）", "");
      text("api", "Base URL", "llmBaseUrl", "", "https://api.deepseek.com/v1");
      secretSetting("api", "API Key", "llmApiKey", "");
      modelSetting("api", "对话模型", "llmModel", "");
      modelSetting("api", "视觉模型", "visionModel", "");
    }
    // 一个「测试连接」：按当前路由（magpie / 直连）发一条最短消息，不再分两条各测一遍
    new Setting(sec("api")).setName("测试连接").setDesc("按当前选择的路由发一条最短消息，确认能用")
      .addButton((b) => b.setButtonText("测试").setCta().onClick(async () => {
        b.setDisabled(true);
        const which = s.magpieEnabled ? "magpie" : "模型";
        try {
          const reply = await chat(this.plugin.settings, [{ role: "user", content: "只回复两个字：通了" }], { maxTokens: 16 });
          new Notice(`${which} 可用 → ${reply}`, 8000);
        } catch (e) { new Notice(`${which} 不可用：${(e && e.message) || e}`, 12000); }
        finally { b.setDisabled(false); }
      }));

    // ⑩ token 账本：每次模型调用都记在这里，按功能分组，一眼看出钱花在哪
    sub("api", "token 用量", "每次模型调用的输入 / 缓存命中 / 输出 token，按功能分组（只统计，不估算金额）", { fold: true });
    const usageBox = sec("api").createDiv({ cls: "vns-token-usage" });
    const renderUsage = () => {
      usageBox.empty();
      const u = s.tokenUsage;
      if (!u || !u.total || !u.total.calls) { usageBox.createEl("p", { text: "还没有模型调用记录" }); return; }
      const n = (v) => Number(v || 0).toLocaleString();
      const rows = [["功能", "调用", "输入", "缓存命中", "输出"]]
        .concat(Object.entries(u.byTag).sort((a, b) => (b[1].input + b[1].output) - (a[1].input + a[1].output))
          .map(([tag, v]) => [tag, n(v.calls), n(v.input), n(v.cached), n(v.output)]))
        .concat([["合计", n(u.total.calls), n(u.total.input), n(u.total.cached), n(u.total.output)]]);
      const tbl = usageBox.createEl("table", { cls: "vns-token-usage-table" });
      for (const r of rows) {
        const tr = tbl.createEl("tr");
        for (const c of r) tr.createEl(r[0] === "合计" ? "th" : "td", { text: c });
      }
    };
    renderUsage();
    new Setting(sec("api")).setName("清空 token 用量").setDesc("")
      .addButton((b) => b.setButtonText("清空").onClick(async () => {
        s.tokenUsage = { total: { input: 0, cached: 0, output: 0, calls: 0 }, byTag: {}, byModel: {} };
        await this.plugin.saveSettings();
        renderUsage();
      }));

    // ---------- ⑥ 支持与反馈 ----------
    const FEEDBACK_MAIL = "1379350278@qq.com";
    const helpSec = sec("help");
    const fbCard = helpSec.createDiv({ cls: "vns-feedback-card" });
    fbCard.createEl("h4", { text: "用着不顺手？直接写信给我" });
    const fbMail = fbCard.createDiv({ cls: "vns-feedback-mail" });
    fbMail.createSpan({ cls: "vns-feedback-mail-label", text: "反馈邮箱" });
    fbMail.createSpan({ cls: "vns-feedback-mail-value", text: FEEDBACK_MAIL });
    fbCard.createEl("p", {
      cls: "vns-feedback-tip",
      text: "这个插件是边用边改出来的：遇到 bug、想要新功能、或者哪里别扭，欢迎发邮件。附上「哪个视频 / 点了什么 / 报什么错（截图更好）」会定位得快很多。不知道说什么？点「写邮件（附使用习惯分析）」，插件会按你的操作统计让模型提炼一段使用建议写进邮件，并生成一份习惯分析 md（在弹出的资源管理器里把它拖进邮件附件即可）。",
    });
    const fbActions = fbCard.createDiv({ cls: "vns-feedback-actions" });
    const fbCopy = fbActions.createEl("button", { cls: "mod-cta", text: "复制邮箱" });
    fbCopy.onclick = async () => {
      const ok = await copyTextToClipboard(FEEDBACK_MAIL);
      new Notice(ok ? `邮箱已复制：${FEEDBACK_MAIL}` : `复制失败，邮箱是 ${FEEDBACK_MAIL}`, 6000);
    };
    const fbWrite = fbActions.createEl("button", { text: "写邮件" });
    fbWrite.onclick = () => {
      try {
        window.open(`mailto:${FEEDBACK_MAIL}?subject=${encodeURIComponent("Video Note Studio 反馈")}`);
      } catch (e) {
        new Notice(`系统没有默认邮件客户端，邮箱：${FEEDBACK_MAIL}`, 8000);
      }
    };
    const fbHabit = fbActions.createEl("button", { text: "写邮件（附使用习惯分析）" });
    fbHabit.onclick = async () => {
      fbHabit.disabled = true;
      try {
        await this.plugin.sendFeedbackWithHabits(FEEDBACK_MAIL);
      } catch (e) {
        new Notice(`生成失败：${(e && e.message) || e}`, 9000);
      } finally {
        fbHabit.disabled = false;
      }
    };
    const fbDiag = fbActions.createEl("button", { text: "复制诊断信息" });
    fbDiag.onclick = async () => {
      const ver = (this.plugin.manifest && this.plugin.manifest.version) || "?";
      const bili = this.plugin.biliFavReady()
        ? `已登录${(this.plugin.settings.biliUser && this.plugin.settings.biliUser.uname) ? `（${this.plugin.settings.biliUser.uname}）` : ""}`
        : "未登录";
      const douyin = this.plugin.douyinCookieHeader() ? "有 Cookie" : "无 Cookie";
      const lines = [
        `Video Note Studio ${ver}`,
        `Obsidian ${(typeof window !== "undefined" && window.app && window.app.version) || (this.app && this.app.appVersion) || "?"}`,
        `平台 ${navigator.platform || "?"} / Electron ${(navigator.userAgent.match(/Electron\/[\d.]+/) || ["?"])[0]}`,
        `B站登录：${bili}`,
        `抖音 Cookie：${douyin}`,
        `内置 PDF 阅读器：${this.plugin.settings.pdfEmbedded === false ? "关闭" : "开启"}`,
        `转录：${this.plugin.settings.asrEnabled ? "开启" : "关闭"}（模型 ${this.plugin.settings.asrModel || "small"}，设备 ${this.plugin.settings.asrDevice || "auto"}）`,
        `模型：${this.plugin.settings.magpieEnabled ? "magpie 路由" : (this.plugin.settings.llmModel || "未配置")}`,
        `收藏笔记目录：${this.plugin.settings.favFolder || "（库根目录）"}${this.plugin.settings.biliFavFolder ? ` / B站：${this.plugin.settings.biliFavFolder}` : ""}`,
      ];
      const ok = await copyTextToClipboard(lines.join("\n"));
      new Notice(ok ? "诊断信息已复制，粘进邮件里就行" : "复制失败", 6000);
    };
    // 使用习惯统计：原来塞在「笔记与目录」分区，和目录/播放器混在一起，挪到这里
    sub("help", "使用习惯统计", "习惯笔记存到哪里在「笔记 → 收件箱目录」的展开区里设置");
    toggle("help", "记录使用习惯", "habitEnabled", "");
    const habitModel = s.magpieEnabled
      ? `${s.magpieModel || "auto/deepseek-v4.1-flash"}（magpie 路由）`
      : (s.llmModel || "deepseek-chat");
    new Setting(helpSec).setName("AI 分析使用习惯")
      .setDesc(`分析模型：${habitModel}`)
      .addButton((b) => b.setButtonText("生成分析").setCta().onClick(async () => {
        b.setDisabled(true);
        try { await this.plugin.writeHabitNote(); } catch (e) { new Notice(`生成失败：${(e && e.message) || e}`, 9000); }
        finally { b.setDisabled(false); }
      }));
    // 清空使用习惯：一步误点数据就没了，改成两步——点一下先进确认状态，3 秒不点自动恢复原样
    let habitArmedAt = 0;
    new Setting(helpSec).setName("清空使用习惯").setDesc("清空后「AI 分析使用习惯」要重新积累数据")
      .addButton((b) => b.setButtonText("清空").setWarning().onClick(async () => {
        const now = Date.now();
        if (now - habitArmedAt > 3000) {
          habitArmedAt = now;
          b.setButtonText("再点一次确认");
          setTimeout(() => {
            if (Date.now() - habitArmedAt >= 3000) { habitArmedAt = 0; b.setButtonText("清空"); }
          }, 3000);
          return;
        }
        habitArmedAt = 0;
        b.setButtonText("清空");
        s.habits = { counters: {}, events: [] };
        await this.plugin.saveSettings();
        new Notice("使用习惯已清空");
      }));

    // 页面内重画：把滚动位置写回去（外部跳转 / 首次打开走上面的 scrollToSection）
    this._rendered = true;
    this._jump = false;
    this._jumpOpenBili = false;
    if (keepScroll) this.restoreScroll(keepScroll);
  }

}

/* ============================ 模型 & yt-dlp ============================ */

/** 拉取直连服务商的模型列表（OpenAI 兼容 /models），供设置页下拉选择 */
async function fetchLlmModels(settings) {
  const base = String(settings.llmBaseUrl || "").trim().replace(/\/+$/, "");
  if (!base) throw new Error("先在「模型 API」分区填 Base URL");
  const headers = {};
  if (settings.llmApiKey) headers.Authorization = `Bearer ${settings.llmApiKey}`;
  let res;
  try {
    res = await requestUrl({ url: `${base}/models`, method: "GET", headers, throw: false });
  } catch (e) {
    throw new Error(`请求失败（${(e && e.message) || e}）`);
  }
  if (!res || res.status >= 400) throw new Error(`HTTP ${res ? res.status : "无响应"}：服务商未返回模型列表`);
  let body = null;
  try { body = res.json || JSON.parse(res.text || "{}"); } catch (e) { /* ignore */ }
  const arr = body && (Array.isArray(body.data) ? body.data : Array.isArray(body.models) ? body.models : null);
  const ids = (arr || [])
    .map((m) => (typeof m === "string" ? m : (m && (m.id || m.name))))
    .filter((x) => typeof x === "string" && x);
  if (!ids.length) throw new Error("接口返回里没有模型列表（该服务商可能不支持 /models）");
  return Array.from(new Set(ids)).sort();
}

/** magpie 网关当前可用的模型：优先 deepseek-v4.1-flash，其次任意 deepseek，最后第一个 */
async function pickMagpieModel(base) {
  try {
    const res = await requestUrl({ url: `${String(base || "").replace(/\/+$/, "")}/models`, method: "GET", throw: false });
    if (!res || res.status >= 400) return "";
    let body = null;
    try { body = res.json || JSON.parse(res.text || "{}"); } catch (e) { return ""; }
    const ids = (Array.isArray(body && body.data) ? body.data : [])
      .map((m) => (typeof m === "string" ? m : (m && m.id)))
      .filter(Boolean);
    return ids.find((id) => /deepseek-v4\.1-flash$/i.test(id)) || ids.find((id) => /deepseek/i.test(id)) || ids[0] || "";
  } catch (e) { return ""; }
}

/**
 * token 账本：按功能记 input / cached / output，存在 settings.tokenUsage（随设置落盘，不用另开文件）。
 * 只记数、不阻塞；接口没返回 usage 就跳过。
 */
function addTokenUsage(settings, tag, usage, model) {
  if (!usage || typeof usage !== "object") return;
  const u = settings.tokenUsage || (settings.tokenUsage = { total: { input: 0, cached: 0, output: 0, calls: 0 }, byTag: {}, byModel: {} });
  const inp = Number(usage.prompt_tokens) || 0;
  const out = Number(usage.completion_tokens) || 0;
  const cached = Number(usage.prompt_cache_hit_tokens ?? (usage.prompt_tokens_details && usage.prompt_tokens_details.cached_tokens)) || 0;
  const add = (o) => { o.input += inp; o.cached += cached; o.output += out; o.calls += 1; };
  add(u.total);
  add(u.byTag[tag] || (u.byTag[tag] = { input: 0, cached: 0, output: 0, calls: 0 }));
  add(u.byModel[model] || (u.byModel[model] = { input: 0, cached: 0, output: 0, calls: 0 }));
  // 账本随设置落盘；2 秒内连续调用合并成一次写盘
  if (!ACTIVE_PLUGIN) return;
  clearTimeout(ACTIVE_PLUGIN._usageTimer);
  ACTIVE_PLUGIN._usageTimer = setTimeout(() => { try { ACTIVE_PLUGIN.saveSettings().catch(() => {}); } catch (e) { /* ignore */ } }, 2000);
}

let ACTIVE_PLUGIN = null;

/** 稳定的短哈希（摘要缓存键用；不引入 crypto，避免移动端 / 测试桩没有该模块） */
function hashString(s) {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < s.length; i += 1) {
    const ch = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return `${(h2 >>> 0).toString(16)}${(h1 >>> 0).toString(16)}`;
}

/**
 * 视频提问的上下文挑选：长逐字稿不再盲截前 26000 字，而是按问题里的词给每行打分，
 * 取高分行并带上前后各一行上下文，按时间顺序拼回去。
 * ponytail: 纯词频打分，不懂同义词；挑不出来就退回「截前 26000 字」的老办法
 */
function pickRelevantTranscript(rows, question) {
  // 中文按 2 字滑窗、英文/数字按整词切关键词；疑问词 / 口语词（「什么」「时候」…）切完再滤掉
  const STOP = /^(什么|怎么|为什|如何|哪些|哪个|这个|那个|关于|请问|一下|时候|可以|是否|没有|吗|呢|的|了|是|有|和|与|及|或|在|把|被|对|给|从|到)$/;
  const words = new Set();
  for (const w of String(question || "").toLowerCase().match(/[a-z0-9_]{2,}|[\u4e00-\u9fa5]+/g) || []) {
    if (!/[\u4e00-\u9fa5]/.test(w)) { words.add(w); continue; }
    for (let i = 0; i + 2 <= w.length; i += 1) { const g = w.slice(i, i + 2); if (!STOP.test(g)) words.add(g); }
  }
  if (!words.size) return "";
  // 命中数 ≥ 2 的行才算相关（单个 2 字词太容易碰巧撞上）
  const score = rows.map(([t, s]) => {
    const low = String(s).toLowerCase();
    let n = 0;
    for (const w of words) if (low.includes(w)) n += 1;
    return n;
  });
  const hit = score.map((n, i) => (n >= 2 ? i : -1)).filter((i) => i >= 0);
  if (!hit.length) return "";
  const keep = new Set();
  for (const i of hit) for (let j = Math.max(0, i - 1); j <= Math.min(rows.length - 1, i + 1); j += 1) keep.add(j);
  return [...keep].sort((a, b) => a - b).map((i) => `[${fmtTime(rows[i][0])}] ${rows[i][1]}`).join("\n");
}

/** 字幕行去重：丢掉空行和「和上一行一样」的行（相邻两帧掩码略有差异时会重复） */
function dedupeSubtitleRows(rows) {
  const out = [];
  let last = "";
  for (const r of rows || []) {
    const line = String((r && r[1]) || "").trim();
    if (!line || line === last) continue;
    last = line;
    out.push([Number(r[0]) || 0, line]);
  }
  return out;
}

/** 摘要缓存键：转录内容 + 标题 + 模板 + 模型 + 深度笔记开关，任一变化都算不同的一次生成 */
function summaryCacheKey(settings, meta, body, opts) {
  const tpl = opts && opts.article ? "a" : "v";
  const model = settings.noteModel || settings.magpieModel || settings.llmModel || "";
  const custom = String((opts && opts.article ? settings.promptDeepArticle : settings.promptDeep) || "").trim();
  // deepNotes 关掉后走的是简版模板，结果和深度笔记完全不同，必须算进 key
  const deep = settings.deepNotes !== false ? 1 : 0;
  return hashString(JSON.stringify([tpl, model, cheapModel(settings, ""), custom, deep, meta && meta.title, opts && opts.withTimestamps ? 1 : 0, body.length, body]));
}

/** 便宜模型：设置里配了就用它（只对 magpie 路由生效），没配就退回调用方给的默认模型 */
function cheapModel(settings, fallback) {
  if (!settings.magpieEnabled) return fallback;
  const m = String(settings.cheapModel || "").trim();
  return m || fallback;
}

async function chat(settings, messages, opts = {}) {
  const useMagpie = !!settings.magpieEnabled;
  if (!useMagpie && !settings.llmApiKey) {
    throw new Error("还没配置模型 API Key（设置 → Video Note Studio；或开启「使用 magpie 路由」）");
  }
  const base = useMagpie
    ? (settings.magpieBaseUrl || "http://127.0.0.1:3425/v1")
    : settings.llmBaseUrl;
  const model = useMagpie
    ? (opts.model || settings.magpieModel || "auto/deepseek-v4.1-flash")
    : (opts.model || settings.llmModel);
  const headers = { "Content-Type": "application/json" };
  if (!useMagpie && settings.llmApiKey) headers.Authorization = `Bearer ${settings.llmApiKey}`;

  const url = `${String(base).replace(/\/+$/, "")}/chat/completions`;

  const call = async (modelId, maxTokens) => {
    // 模型接口挂起时命令会永久 pending，加一层超时（requestUrl 本身没有 deadline 参数）
    // 默认放宽到 180s：6000 token 的笔记在慢模型上 120s 不够，会被自己的超时掐断
    const timeoutMs = opts.timeoutMs || 180000;
    let timer = null;
    const res = await Promise.race([
      requestUrl({
        url, method: "POST", throw: false, headers,
        body: JSON.stringify({ model: modelId, messages, temperature: opts.temperature ?? 0.3, max_tokens: maxTokens || opts.maxTokens || 2048 }),
      }),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(`模型接口超时（${Math.round(timeoutMs / 1000)}s）`)), timeoutMs);
      }),
    ]).finally(() => { if (timer) clearTimeout(timer); });
    if (res.status >= 400) {
      const hint = useMagpie ? "（magpie 路由不可达？检查本地 magpie 服务是否在运行）" : "";
      throw new Error(`模型接口 ${res.status}${hint}: ${String(res.text || "").slice(0, 200)}`);
    }
    const data = res.json || JSON.parse(res.text || "{}");
    const msg = data.choices && data.choices[0] && data.choices[0].message;
    addTokenUsage(settings, opts.tag || "其他", data.usage, modelId);
    return (msg && msg.content ? msg.content : "").trim();
  };

  try {
    return await call(model);
  } catch (e) {
    const msg = String((e && e.message) || e);
    // ① 限流 / 网关抖动：等一会儿原样重试一次。分段提炼并发 3 批时最容易撞 429，
    //    不重试的话整段会直接失败，用户看到的是「摘要生成失败」
    if (/模型接口 (429|500|502|503|504)\b/.test(msg)) {
      const wait = 1500 + Math.floor(Math.random() * 1500);
      console.debug("[vns] 模型接口限流/抖动，", wait, "ms 后重试一次");
      await new Promise((r) => setTimeout(r, wait));
      try { return await call(model); } catch (e0) { /* 继续往下兜底 */ }
    }
    // ② magpie 里没有这个模型（路由组改名 / 默认值过期）→ 现场从 /v1/models 挑一个能用的再试
    if (useMagpie && /knows no model/i.test(msg)) {
      const alt = await pickMagpieModel(base);
      if (alt && alt !== model) {
        console.debug("[vns] magpie 没有模型", model, "→ 改用", alt);
        try { return await call(alt); } catch (e2) { /* 继续往下兜底 */ }
      }
    }
    // ③ 推理型模型把 max_tokens 全花在思考上（网关报 empty reply + limit）→ 放大额度再来一次
    const lim = msg.match(/limit was (\d+) tokens/i);
    if (lim) {
      const bigger = Math.min(16000, Math.max(4000, Number(lim[1]) * 3));
      console.debug("[vns] 模型额度被推理吃光，放大到", bigger);
      try { return await call(model, bigger); } catch (e3) { /* 继续往下兜底 */ }
    }
    // ④ 主模型挂了就换备用模型试一次；备用也没配就把原始错误抛上去
    const fb = String(settings.fallbackModel || "").trim();
    if (!fb || fb === model) throw e;
    console.debug("[vns] 主模型失败，改用备用模型", fb, msg);
    return await call(fb);
  }
}

/* 插件启动过的外部进程；插件卸载时要全部杀掉，否则转录会一直跑下去 */
const LIVE_PROCS = new Set();

function runProcess(bin, args, cwd, timeoutMs) {  return new Promise((resolve, reject) => {
    if (!cp) return reject(new Error("当前环境不能启动外部进程（仅桌面版支持）"));
    let out = "";
    let err = "";
    let timer = null;
    const p = cp.spawn(bin, args, { cwd, windowsHide: true });
    LIVE_PROCS.add(p);
    const done = () => { LIVE_PROCS.delete(p); if (timer) clearTimeout(timer); };
    if (timeoutMs) {
      timer = setTimeout(() => {
        try { p.kill(); } catch (e) { /* ignore */ }
        done();
        reject(new Error(`外部进程超时（${Math.round(timeoutMs / 1000)}s）`));
      }, timeoutMs);
    }
    p.stdout.on("data", (d) => { out += d.toString("utf8"); });
    p.stderr.on("data", (d) => { err += d.toString("utf8"); });
    p.on("error", (e) => { done(); reject(new Error(`无法运行 ${bin}：${e.message}`)); });
    p.on("close", (code) => {
      done();
      if (code === 0) resolve(out);
      else reject(new Error((err || `退出码 ${code}`).trim().slice(-800)));
    });
  });
}

/**
 * 字幕行清洗：模型/OCR 常给「- 无」「no subtitle」这类占位，还会在中文之间插空格。
 * 空串表示这帧没有字幕。
 */
function cleanSubtitleLine(text) {
  let s = String(text || "").replace(/\r/g, "").trim();
  s = s.replace(/^[-*>\s]+/, "").trim();
  if (!s) return "";
  if (/^(?:-|—|无|没有|无字幕|暂无|none|n\/a|no subtitles?)[\s。.!！]*$/i.test(s)) return "";
  s = s.replace(/([\u4e00-\u9fa5])\s+(?=[\u4e00-\u9fa5])/g, "$1");
  return s.replace(/\s+/g, " ").trim().slice(0, 160);
}

/** 同 runProcess，但要二进制 stdout（抽帧指纹用） */
function runProcessBinary(bin, args, timeoutMs) {
  return new Promise((resolve, reject) => {
    if (!cp) return reject(new Error("当前环境不能启动外部进程（仅桌面版支持）"));
    const bufs = [];
    let err = "";
    let timer = null;
    const p = cp.spawn(bin, args, { windowsHide: true });
    LIVE_PROCS.add(p);
    const done = () => { LIVE_PROCS.delete(p); if (timer) clearTimeout(timer); };
    if (timeoutMs) {
      timer = setTimeout(() => {
        try { p.kill(); } catch (e) { /* ignore */ }
        done();
        reject(new Error(`外部进程超时（${Math.round(timeoutMs / 1000)}s）`));
      }, timeoutMs);
    }
    p.stdout.on("data", (d) => bufs.push(d));
    p.stderr.on("data", (d) => { err += d.toString("utf8"); });
    p.on("error", (e) => { done(); reject(new Error(`无法运行 ${bin}：${e.message}`)); });
    p.on("close", (code) => {
      done();
      if (code === 0) resolve(Buffer.concat(bufs));
      else reject(new Error((err || `退出码 ${code}`).trim().slice(-800)));
    });
  });
}

/**
 * 画面指纹（平均哈希）：ffmpeg 输出的 8×8 灰度像素 → 64 位 0/1。
 * 相邻两帧距离很小说明画面没变（幻灯片没翻页），不必反复问视觉模型。
 */
function frameHash(raw) {
  if (!raw || raw.length < 64) return [];
  const px = Array.from(raw.slice(0, 64));
  const mean = px.reduce((s, v) => s + v, 0) / 64;
  return px.map((v) => (v >= mean ? 1 : 0));
}

function frameHashDistance(a, b) {
  if (!a || !b || !a.length || a.length !== b.length) return 64;
  let d = 0;
  for (let i = 0; i < a.length; i += 1) if (a[i] !== b[i]) d += 1;
  return d;
}

/**
 * 字幕条「亮字掩码」：只留很亮的像素（字幕多为白字），返回与上一帧的差异比例 0–1。
 * 8×8 平均哈希对字幕条太粗（同一句能差 23 位、换字幕反而差 0 位），逐像素比整帧又会被
 * 运动背景淹没；只比亮像素时，同一句字幕 ≈ 0–18%，换字幕 ≥ 57%（实测三种背景）。
 * ponytail: 假设字幕是浅色字，深色字幕会被当成「没变化」而多送几帧，不影响正确性
 */
function brightMaskXor(a, b) {
  if (!a || !b || a.length !== b.length || !a.length) return 1;
  let on = 0;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    const x = a[i] > 215;
    const y = b[i] > 215;
    if (x) on += 1;
    if (x !== y) diff += 1;
  }
  return on ? diff / on : 0;
}

/** 卸载插件时调用：杀掉所有还活着的子进程 */
function killAllProcs() {
  for (const p of LIVE_PROCS) { try { p.kill(); } catch (e) { /* ignore */ } }
  LIVE_PROCS.clear();
}

/**
 * 并发池：同时最多 limit 个 worker 在跑，结果按原顺序返回。
 * 批量生成几十条时串行太慢，但也不能无限并发（平台会风控），所以固定小并发。
 */
async function mapLimit(items, limit, worker) {
  const out = new Array(items.length);
  let cursor = 0;
  const n = Math.max(1, Math.min(limit, items.length));
  const runners = [];
  for (let k = 0; k < n; k += 1) {
    runners.push((async () => {
      while (true) {
        const i = cursor;
        cursor += 1;
        if (i >= items.length) return;
        out[i] = await worker(items[i], i);
      }
    })());
  }
  await Promise.all(runners);
  return out;
}

/** 按主机限速：同一域名两次请求至少间隔 minGapMs，避免批量时被平台当成刷接口 */
function makeHostThrottle(minGapMs) {
  const last = new Map();
  return async function throttle(url) {
    let host = "default";
    try { host = new URL(String(url)).host || "default"; } catch (e) { /* ignore */ }
    const prev = last.get(host) || 0;
    const wait = prev + minGapMs - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    last.set(host, Date.now());
  };
}

/** 平台接口节流器：B站 / 抖音各 350ms 最小间隔 */
const hostThrottle = makeHostThrottle(350);

/**
 * 原子写文本：先写 .tmp 再改名。
 * 直接覆盖写在崩溃或同步冲突时会留下被截断的空文件，索引丢了就等于重复生成笔记。
 */
async function writeTextAtomic(adapter, path, text) {
  const tmp = `${path}.tmp`;
  await adapter.write(tmp, text);
  try {
    if (typeof adapter.rename === "function") { await adapter.rename(tmp, path); return; }
  } catch (e) { /* 某些适配器不支持 rename，退化成覆盖写 */ }
  await adapter.write(path, text);
  try { if (await adapter.exists(tmp)) await adapter.remove(tmp); } catch (e) { /* ignore */ }
}

/* ---------- 语音模型下载 ---------- */

const VOICE_MODELS = ["tiny", "base", "small", "medium", "large-v3"];
const VOICE_MODEL_HINT = { tiny: 76, base: 145, small: 484, medium: 1530, "large-v3": 3090 }; // MB 估算，仅用于进度提示

class VoiceModelSetupModal extends Modal {
  constructor(app, plugin, opts) {
    super(app);
    this.plugin = plugin;
    this.opts = opts || {};
    this.model = String((plugin.settings && plugin.settings.asrModel) || "small").trim() || "small";
    this.cancelled = false;
    this.running = false;
  }

  onOpen() {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.createEl("h2", { text: "下载语音模型" });
    contentEl.createEl("p", {
      text: "从 hf-mirror.com 下载 faster-whisper 模型到本地，下完直接用于转录，之后不用再联网拉权重。模型越大越准、也越慢。",
    });
    new Setting(contentEl)
      .setName("模型")
      .setDesc("large-v3 约 3 GB（推荐），small 约 480 MB（快）")
      .addDropdown((d) => {
        for (const m of VOICE_MODELS) d.addOption(m, m);
        d.setValue(this.model);
        d.onChange((v) => { this.model = v; this.renderState(); });
      });
    this.infoEl = contentEl.createEl("div");
    this.infoEl.style.cssText = "font-size:12px;opacity:.75;margin:6px 0;word-break:break-all";
    const bar = contentEl.createEl("div");
    bar.style.cssText = "height:8px;border-radius:4px;background:var(--background-modifier-border);overflow:hidden;margin:10px 0";
    this.fillEl = bar.createEl("div");
    this.fillEl.style.cssText = "height:100%;width:0%;background:var(--interactive-accent);transition:width .2s";
    this.statEl = contentEl.createEl("div");
    this.statEl.style.cssText = "font-family:var(--font-monospace);font-size:12px;min-height:18px;word-break:break-all";
    const row = new Setting(contentEl);
    this.startBtn = row.addButton((b) => b.setButtonText("开始下载").setCta().onClick(() => this.start()));
    row.addButton((b) => b.setButtonText("取消").onClick(() => { this.cancelled = true; this.setStat("正在取消…"); }));
    row.addButton((b) => b.setButtonText("关闭").onClick(() => this.close()));
    this.renderState();
  }

  onClose() {
    this.cancelled = true;
    this.contentEl.empty();
  }

  setStat(t) {
    if (this.statEl) this.statEl.setText(String(t));
  }

  fmtMB(n) {
    return `${(Number(n || 0) / 1048576).toFixed(1)} MB`;
  }

  renderState() {
    const name = this.model;
    const dir = this.plugin.localModelDir(name);
    if (this.plugin.localModelDirReady(name)) {
      const mb = Math.round(this.plugin.modelDirBytes(name) / 1048576);
      this.infoEl.setText(`已下载：${dir}（${mb} MB）。再点「开始下载」会校验并补齐缺失文件。`);
    } else if (this.plugin.hfCachedModel(name)) {
      this.infoEl.setText("这个模型 faster-whisper 已经自动下过（在 HF 缓存里），可以直接转录；再下载会另存一份到上面的目录。");
    } else {
      const hint = VOICE_MODEL_HINT[name] || 0;
      this.infoEl.setText(`将下载到：${dir}${hint ? `｜预计约 ${hint} MB` : ""}`);
    }
  }

  update(p) {
    if (!p) return;
    if (p.skipped) { this.setStat(`跳过 ${p.file}（该模型不含此文件）`); return; }
    const fTotal = Number(p.fileTotal) || 0;
    const fGot = Number(p.fileBytes) || 0;
    const pct = fTotal > 0 ? Math.min(100, Math.round((fGot / fTotal) * 100)) : 0;
    if (this.fillEl) this.fillEl.style.width = `${pct}%`;
    const parts = [`${p.file || ""} ${Number(p.fileIndex) + 1}/${p.fileCount || 1}`];
    if (fTotal > 0) parts.push(`${this.fmtMB(fGot)} / ${this.fmtMB(fTotal)} · ${pct}%`);
    else parts.push(this.fmtMB(fGot));
    const speed = Number(p.speed) || 0;
    if (speed > 0) parts.push(`${(speed / 1048576).toFixed(1)} MB/s`);
    if (p.hintMB) parts.push(`累计 ${this.fmtMB(p.got)} / 约 ${p.hintMB} MB`);
    this.setStat(parts.join("｜"));
  }

  async start() {
    if (this.running) return;
    this.running = true;
    this.cancelled = false;
    if (this.startBtn) this.startBtn.setDisabled(true);
    this.setStat("准备中…");
    try {
      const r = await this.plugin.prepareVoiceModel(this.model, {
        isCancelled: () => this.cancelled,
        onProgress: (p) => { if (p && !p.done) this.update(p); },
      });
      this.plugin.settings.asrModel = this.model;
      try { await this.plugin.saveSettings(); } catch (e) { /* ignore */ }
      if (this.fillEl) this.fillEl.style.width = "100%";
      this.setStat(`完成：${this.model}（${this.fmtMB(r.bytes)}）`);
      new Notice(`语音模型 ${this.model} 已就绪，可以直接转录了`, 9000);
      if (typeof this.opts.onDone === "function") this.opts.onDone();
    } catch (e) {
      const errText = String((e && e.message) || e);
      if (this.cancelled) this.setStat("已取消（已下载的部分会保留，下次续传）");
      else {
        this.setStat(`失败：${errText}`);
        new Notice(`模型下载失败：${errText}`, 12000);
      }
    } finally {
      this.running = false;
      if (this.startBtn) this.startBtn.setDisabled(false);
    }
  }
}

/* ============================ 拆书 ============================ */

function parseEpub(buffer) {
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);
  const dec = new TextDecoder("utf-8");
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 66000); i -= 1) {
    if (view.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error("不是合法的 EPUB（找不到 zip 目录）");
  const count = view.getUint16(eocd + 10, true);
  let off = view.getUint32(eocd + 16, true);
  const files = [];
  for (let i = 0; i < count; i += 1) {
    if (view.getUint32(off, true) !== 0x02014b50) break;
    const method = view.getUint16(off + 10, true);
    const csize = view.getUint32(off + 20, true);
    const nameLen = view.getUint16(off + 28, true);
    const extraLen = view.getUint16(off + 30, true);
    const commentLen = view.getUint16(off + 32, true);
    const localOff = view.getUint32(off + 42, true);
    const name = dec.decode(bytes.subarray(off + 46, off + 46 + nameLen));
    files.push({ name, method, csize, localOff });
    off += 46 + nameLen + extraLen + commentLen;
  }
  const readEntry = (entry) => {
    const lo = entry.localOff;
    const nameLen = view.getUint16(lo + 26, true);
    const extraLen = view.getUint16(lo + 28, true);
    const start = lo + 30 + nameLen + extraLen;
    const raw = bytes.subarray(start, start + entry.csize);
    if (entry.method === 0) return new TextDecoder("utf-8").decode(raw);
    return require("zlib").inflateRawSync(raw).toString("utf8");
  };
  const chapters = [];
  for (const f of files) {
    if (!/\.x?html?$/i.test(f.name)) continue;
    try {
      const text = htmlToText(readEntry(f));
      if (text.length > 200) chapters.push({ name: f.name, text });
    } catch (e) { /* 跳过坏条目 */ }
  }
  chapters.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  return chapters;
}

function splitChapters(text) {
  const parts = String(text).split(/\n(?=#{1,2}\s|第[一二三四五六七八九十百零\d]+[章回节]\s?)/);
  return parts.filter((p) => p.trim().length > 200).map((p) => {
    const first = p.trim().split(/\r?\n/)[0].replace(/^#+\s*/, "").slice(0, 60);
    return { name: first || "章节", text: p.trim() };
  });
}

/* ============================ 选择器 / 弹窗 ============================ */

/** 「打开本地音视频」先问来源：库内文件 or 磁盘文件 */
class LocalChooserModal extends Modal {
  constructor(app, onVault, onDisk) {
    super(app);
    this.onVault = onVault;
    this.onDisk = onDisk;
  }
  onOpen() {
    const { contentEl } = this;
    contentEl.createEl("h3", { text: "打开本地文件" });
    const row = contentEl.createDiv();
    row.style.cssText = "display:flex;gap:8px;margin:12px 0 8px";
    const b1 = row.createEl("button", { text: "库内文件（按名称搜索）" });
    b1.onclick = () => { this.close(); this.onVault(); };
    const b2 = row.createEl("button", { cls: "mod-cta", text: "从磁盘选择…" });
    b2.onclick = () => { this.close(); this.onDisk(); };
    contentEl.createEl("p", {
      cls: "setting-item-description",
      text: "支持音视频、PDF、Markdown 与纯文本；也可以把完整路径（例如 D:\\视频\\a.mp4、D:\\资料\\手册.pdf）直接粘到地址栏，回车打开。",
    });
  }
  onClose() { this.contentEl.empty(); }
}

class LocalVideoSuggest extends FuzzySuggestModal {
  constructor(app, onPick) { super(app); this.onPick = onPick; this.setPlaceholder("选一个库内文件（音视频 / 文档）"); }
  getItems() {
    return this.app.vault.getFiles().filter((f) => LOCAL_OPEN_EXT.includes((f.extension || "").toLowerCase()));
  }
  getItemText(f) { return f.path; }
  onChooseItem(f) { this.onPick(f); }
}

class FilePickModal extends FuzzySuggestModal {
  constructor(app, exts, onPick, hint) {
    super(app);
    this.exts = exts;
    this.onPick = onPick;
    this.setPlaceholder(hint || "选一个文件");
  }
  getItems() { return this.app.vault.getFiles().filter((f) => this.exts.includes((f.extension || "").toLowerCase())); }
  getItemText(f) { return f.path; }
  onChooseItem(f) { this.onPick(f); }
}

class UrlModal extends Modal {
  constructor(app, onSubmit, initial, titleText, okText) {
    super(app);
    this.onSubmit = onSubmit;
    this.initial = initial || "";
    this.titleText = titleText || "贴一个链接";
    this.okText = okText || "生成笔记";
  }
  onOpen() {
    const { contentEl } = this;
    // 与播放器顶部输入行像素级同款：vns-input-row + vns-url + vns-btn-group（▶ 主按钮 + ✕ 清除）
    // 无标题行——基准图（播放器 toolbar）里输入行就是第一行
    this.modalEl.addClass("vns-url-modal");
    const row = contentEl.createDiv({ cls: "vns-input-row" });
    const input = row.createEl("input", { type: "text", cls: "vns-url", placeholder: "粘贴视频 / 网页链接…" });
    input.value = this.initial;
    input.focus();
    const btns = row.createDiv({ cls: "vns-btn-group" });
    const submit = () => { this.close(); this.onSubmit(input.value.trim()); };
    const ok = vnsButton(btns, this.okText, "is-accent", "play");
    ok.addEventListener("click", submit);
    const clearBtn = btns.createEl("button", { cls: "clickable-icon" });
    clearBtn.setAttribute("aria-label", "清除");
    clearBtn.title = "清空输入";
    setCtlIcon(clearBtn, "x");
    clearBtn.addEventListener("click", () => { input.value = ""; input.focus(); });
    input.addEventListener("keydown", (e) => { if (e.key === "Enter") submit(); });
  }
  onClose() { this.contentEl.empty(); }
}

class TimeModal extends Modal {
  constructor(app, current, duration, resolve) {
    super(app);
    this.current = current;
    this.duration = duration;
    this.resolve = resolve;
    this.done = false;
  }
  onOpen() {
    const { contentEl } = this;
    contentEl.createEl("h3", { text: `打时间戳（当前 ${fmtTime(this.current)}）` });
    const input = contentEl.createEl("input", { type: "text" });
    input.style.width = "100%";
    input.value = fmtTime(this.current);
    input.focus();
    input.select();
    contentEl.createDiv({ cls: "vns-setting-note", text: "支持 90 / 1:30 / 1:02:03 三种写法" }).style.marginTop = "8px";
    const err = contentEl.createDiv({ cls: "vns-setting-note is-error", attr: { role: "alert" } });
    err.style.marginTop = "8px";
    err.style.display = "none";
    const row = contentEl.createDiv({ cls: "vns-dialog-actions" });
    row.createEl("button", { cls: "mod-cta", text: "插入" }).addEventListener("click", () => this.finish(input.value));
    row.createEl("button", { text: "取消" }).addEventListener("click", () => this.close());
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") { e.preventDefault(); this.finish(input.value); }
    });
  }
  /** 解析 90 / 1:30 / 1:02:03；非法返回 NaN（不再把 "abc" 悄悄变成 0:00） */
  static parse(value) {
    const s = String(value == null ? "" : value).trim();
    if (!/^\d{1,4}(?::\d{1,2}){0,2}$/.test(s)) return NaN;
    const parts = s.split(":").map((x) => parseInt(x, 10));
    if (parts.length > 1 && parts.slice(1).some((x) => x > 59)) return NaN;
    return parts.length === 3 ? parts[0] * 3600 + parts[1] * 60 + parts[2]
      : parts.length === 2 ? parts[0] * 60 + parts[1] : parts[0];
  }
  finish(value) {
    const sec = TimeModal.parse(value);
    const err = this.contentEl.querySelector(".vns-setting-note.is-error");
    if (Number.isNaN(sec)) {
      if (err) {
        err.setText(`看不懂「${String(value).trim()}」：请输入秒数（90）、分:秒（1:30）或时:分:秒（1:02:03）`);
        err.style.display = "";
      }
      return;
    }
    this.done = true;
    this.close();
    this.resolve(sec);
  }
  onClose() { this.contentEl.empty(); if (!this.done) this.resolve(null); }
}

/* ============================ B站 扫码登录 ============================ */

class BiliLoginModal extends Modal {
  constructor(app, plugin, onChange) {
    super(app);
    this.plugin = plugin;
    this.onChange = onChange;
    this.cancelled = false;
    this.pollTimer = null;
  }

  onOpen() {
    this.contentEl.addClass("vns-login-modal");
    if (this.plugin.hasBiliLogin()) this.showAccount();
    else this.startLogin().catch((e) => this.showError(e));
  }

  onClose() {
    this.cancelled = true;
    if (this.pollTimer) clearTimeout(this.pollTimer);
    this.contentEl.empty();
  }

  showAccount() {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.createEl("h3", { text: "B站账号" });
    const user = this.plugin.settings.biliUser || {};
    contentEl.createDiv({ cls: "vns-login-account", text: user.uname ? `已登录：${user.uname}` : "已保存登录状态" });
    contentEl.createDiv({ cls: "vns-setting-note", text: "重新加载视频后，将使用你的账号可用清晰度。大会员专属画质仍需对应账号权限。" });
    const row = contentEl.createDiv({ cls: "vns-login-actions" });
    row.createEl("button", { text: "重新扫码", cls: "mod-cta" }).addEventListener("click", () => this.startLogin().catch((e) => this.showError(e)));
    row.createEl("button", { text: "退出登录" }).addEventListener("click", async () => {
      await this.plugin.clearBiliLogin();
      if (this.onChange) await this.onChange(false);
      this.close();
      new Notice("已退出 B站登录");
    });
  }

  showError(error) {
    this.contentEl.empty();
    this.contentEl.createEl("h3", { text: "B站登录失败" });
    this.contentEl.createDiv({ cls: "vns-login-error", text: error && error.message ? error.message : String(error) });
    this.contentEl.createEl("button", { text: "重试", cls: "mod-cta" }).addEventListener("click", () => this.startLogin().catch((e) => this.showError(e)));
  }

  async startLogin() {
    this.cancelled = false;
    if (this.pollTimer) clearTimeout(this.pollTimer);
    const { contentEl } = this;
    contentEl.empty();
    contentEl.createEl("h3", { text: "扫码登录 B站" });
    const status = contentEl.createDiv({ cls: "vns-login-status", text: "正在获取二维码…" });
    const qrBox = contentEl.createDiv({ cls: "vns-login-qr" });
    contentEl.createDiv({ cls: "vns-setting-note", text: "使用哔哩哔哩手机 App 扫码并确认。Cookie 仅保存在本机插件 data.json。" });

    const data = await this.plugin.requestJson("https://passport.bilibili.com/x/passport-login/web/qrcode/generate", this.plugin.biliHeaders());
    if (data.code !== 0 || !data.data || !data.data.qrcode_key) throw new Error(data.message || "二维码生成失败");
    this.qrcodeKey = data.data.qrcode_key;
    if (!qrGenerator) throw new Error("二维码组件缺失（内嵌库异常），请重新安装插件");
    const qr = qrGenerator(0, "M");
    qr.addData(data.data.url);
    qr.make();
    const svg = new DOMParser().parseFromString(qr.createSvgTag(4, 12), "image/svg+xml").documentElement;
    qrBox.empty();
    qrBox.appendChild(svg);
    status.setText("等待扫码…");
    this.poll(status).catch((e) => this.showError(e));
  }

  /** 从任意 URL 里抽取 B站 登录 Cookie（兼容三种返回形态） */
  parseBiliCookies(rawUrl, setCookieHeaders) {
    const cookies = {};
    const names = ["SESSDATA", "bili_jct", "DedeUserID", "DedeUserID__ckMd5", "sid"];
    // 形态 1：登录成功时 data.url 形如 https://.../?SESSDATA=xxx&DedeUserID=yyy&...
    try {
      const u = new URL(String(rawUrl || ""));
      for (const name of names) {
        const v = u.searchParams.get(name);
        if (v) cookies[name] = v;
      }
      // 有些版本把 Cookie 放在 hash 片段里：#SESSDATA=...
      const hash = (u.hash || "").replace(/^#/, "");
      if (hash.includes("SESSDATA")) {
        for (const pair of hash.split("&")) {
          const [k, v] = pair.split("=");
          if (k && names.includes(decodeURIComponent(k)) && v) cookies[decodeURIComponent(k)] = decodeURIComponent(v);
        }
      }
    } catch (e) { /* url 可能为空 */ }
    // 形态 2：Set-Cookie 响应头
    for (const line of setCookieHeaders || []) {
      const first = String(line).split(";")[0];
      const eq = first.indexOf("=");
      if (eq <= 0) continue;
      const k = first.slice(0, eq).trim();
      const v = first.slice(eq + 1);
      if (names.includes(k) && v) cookies[k] = v;
    }
    // 形态 3：rawUrl 本身是 cookieless 的登录态（data.url 为空但 refresh_token 存在）时无法补 SESSDATA
    return cookies;
  }

  async poll(statusEl) {
    if (this.cancelled) return;
    const pollUrl = `https://passport.bilibili.com/x/passport-login/web/qrcode/poll?qrcode_key=${encodeURIComponent(this.qrcodeKey)}`;
    const res = await requestUrl({ url: pollUrl, method: "GET", headers: this.plugin.biliHeaders(), throw: false });
    let data;
    try { data = res.json || JSON.parse(res.text || "{}"); } catch (e) { data = {}; }
    if (this.cancelled) return;
    const code = data.data ? data.data.code : data.code;
    if (code === 0) {
      statusEl.setText("登录成功，正在写入 Cookie…");
      const rawUrl = (data.data && data.data.url) || "";
      // Set-Cookie 可能出现在 requestUrl 的 header 里，也可能被 Electron 自动吸收；两种都收
      let setCookies = [];
      try {
        const hdrs = res.headers || {};
        const sc = hdrs["set-cookie"] || hdrs["Set-Cookie"];
        if (sc) setCookies = Array.isArray(sc) ? sc : [sc];
      } catch (e) { /* ignore */ }
      const cookies = this.parseBiliCookies(rawUrl, setCookies);
      if (!cookies.SESSDATA) {
        // 最后一次机会：登录态可能已被 Electron 会话吸收，直接问会话要
        try {
          const electron = require("electron");
          const session = electron.remote && electron.remote.session ? electron.remote.session.defaultSession : (electron.session && electron.session.defaultSession);
          if (session) {
            const all = await session.cookies.get({ domain: ".bilibili.com" });
            for (const c of all) {
              if (["SESSDATA", "bili_jct", "DedeUserID", "DedeUserID__ckMd5", "sid"].includes(c.name)) cookies[c.name] = c.value;
            }
          }
        } catch (e) { /* ignore */ }
      }
      if (!cookies.SESSDATA) {
        throw new Error("登录已成功，但没能从返回里取到 SESSDATA。请点「重试」再扫一次；若反复失败，把这条报错发我。");
      }
      this.plugin.settings.biliCookies = cookies;
      this.plugin.settings.biliUser = { mid: cookies.DedeUserID || "" };
      await this.plugin.saveSettings();
      await this.plugin.applyBiliCookies();
      await this.plugin.refreshBiliUser();
      if (this.onChange) await this.onChange(true);
      new Notice("B站登录成功，正在重载视频以应用账号画质", 6000);
      this.close();
      return;
    }
    if (code === 86038) { this.showError(new Error("二维码已过期，请重新获取")); return; }
    if (code === 86090) statusEl.setText("已扫码，请在手机上确认登录…");
    else if (code === 86101) statusEl.setText("等待扫码…");
    else {
      this.showError(new Error((data.data && data.data.message) || data.message || `登录状态异常（${code}）`));
      return;
    }
    this.pollTimer = setTimeout(() => this.poll(statusEl).catch((e) => this.showError(e)), 2000);
  }
}

/* ============================ 抖音抓取小窗 ============================ */

/**
 * 打开抖音播放页，等 <video> 真正拿到播放地址后关窗返回。
 * 顺带把 Cookie 写回设置，供 yt-dlp / 转录使用。
 */
class DouyinCaptureModal extends Modal {
  constructor(app, plugin, link, opts = {}) {
    super(app);
    this.plugin = plugin;
    this.link = link;
    this.opts = opts;
    this.done = false;
    this.timer = null;
    this.hardTimer = null;
    this.wv = null;
    this.onDone = null;
  }

  onOpen() {
    const { contentEl } = this;
    contentEl.addClass("vns-douyin-modal");
    contentEl.createEl("h3", { text: "抖音：抓取播放地址" });
    this.statusEl = contentEl.createDiv({
      cls: "vns-setting-note",
      text: "正在打开抖音页面…首次可能需要登录 / 点一下播放键，抓到地址会自动关窗。",
    });
    const actionRow = contentEl.createDiv({ cls: "vns-login-actions" });
    actionRow.createEl("button", { text: "跳过，直接生成笔记" }).addEventListener("click", () => this.finish(null));
    const frame = contentEl.createDiv({ cls: "vns-douyin-frame" });

    const url = this.link.kind === "douyin" && this.link.id
      ? `https://www.douyin.com/video/${this.link.id}`
      : this.link.url;
    try {
      this.wv = this.plugin.createDouyinWebview(frame, url);
    } catch (e) {
      this.statusEl.setText(`内嵌浏览器不可用：${e.message}`);
      return;
    }

    this.wv.addEventListener("dom-ready", () => this.afterReady());
    this.wv.addEventListener("did-fail-load", (ev) => {
      if (ev && (ev.errorCode === -3 || ev.errorCode === 0)) return;
      this.statusEl.setText(`页面加载失败：${ev && ev.errorDescription}`);
    });
    this.wv.style.height = "72vh";
    this.hardTimer = setTimeout(() => this.finish(null, "超时75秒没抓到播放地址"), 80000);
  }

  afterReady() {
    const wv = this.wv;
    // 尽力自动播放（抖音可能要求一次用户手势）
    wv.executeJavaScript("(() => { const v = document.querySelector('video'); if (v) v.play().catch(() => {}); return 1; })()", true).catch(() => {});
    const started = Date.now();
    const poll = async () => {
      if (this.done || !this.wv) return;
      try {
        await wv.executeJavaScript("(() => { const v = document.querySelector('video'); if (v && v.paused) { v.muted = true; const p = v.play(); if (p && p.catch) p.catch(() => {}); } return 1; })()", true);
      } catch (e) { /* ignore */ }
      if (this.opts.cookieOnly && Date.now() - started > 4000) {
        const cookie = await this.plugin.harvestDouyinCookies(wv).catch(() => "");
        this.finish({ cookie, mediaUrl: "" });
        return;
      }
      const st = await this.plugin.readDouyinState(wv);
      const media = st ? this.plugin.pickDouyinMedia(st) : "";
      const picked = media && /^https?:/i.test(media) ? media : "";
      this.dbg = {
        elapsedMs: Date.now() - started,
        href: (st && st.href) || "",
        title: (st && st.title) || "",
        hasVideo: !!(st && st.hasVideo),
        paused: !!(st && st.paused),
        src: (st && st.src) || "",
        dur: (st && st.dur) || 0,
        routerPlay: (st && st.routerPlay) || [],
        res: ((st && st.mediaUrls) || []).slice(-4),
        picked,
        notFound: !!(st && st.notFound),
      };
      if (st && st.notFound) {
        this.finish(null, "抖音说这个视频不存在（可能已删除/仅自己可见）");
        return;
      }
      if (picked) {
        const cookie = await this.plugin.harvestDouyinCookies(wv).catch(() => "");
        this.plugin.settings.douyinCookieAt = Date.now();
        this.finish({
          mediaUrl: picked,
          duration: Math.round(st.dur || 0),
          title: (st.desc || "").trim() || (st.title || "").replace(/\s*-\s*抖音.*$/, "").trim(),
          desc: (st.desc || "").trim(),
          author: (st.author || "").trim(),
          stats: [
            st.likes ? `点赞 ${st.likes}` : "",
            st.comments ? `评论 ${st.comments}` : "",
            st.collects ? `收藏 ${st.collects}` : "",
            st.shares ? `分享 ${st.shares}` : "",
          ].filter(Boolean).join(" ｜ "),
          cookie,
        });
        return;
      }
      if (Date.now() - started > 75000) {
        const cookie = await this.plugin.harvestDouyinCookies(wv).catch(() => "");
        this.finish({ mediaUrl: "", cookie }, "75秒没抓到播放地址（试试在窗口里登录/点播放后再来）");
        return;
      }
      this.statusEl.setText(st && st.hasVideo
        ? "检测到播放器，等它开始播放…（点一下窗口里的播放键会更快）"
        : "页面已加载，正在等待播放器…");
      this.timer = setTimeout(poll, 900);
    };
    this.timer = setTimeout(poll, 700);
  }

  finish(result, tip) {
    if (this.done) return;
    this.done = true;
    try {
      const fsx = nodeFs;
      fsx.writeFileSync(nodePath.join(nodeOs.tmpdir(), "vns-douyin-capture.json"),
        JSON.stringify({
          at: new Date().toISOString(),
          url: (this.link && this.link.url) || "",
          tip: tip || "",
          mediaUrl: (result && result.mediaUrl) || "",
          dbg: this.dbg || null,
        }, null, 2));
    } catch (e) { console.debug("[vns] 抓取调试写入失败", e.message); }
    if (this.timer) clearTimeout(this.timer);
    if (this.hardTimer) clearTimeout(this.hardTimer);
    const cb = this.onDone;
    this.onDone = null;
    this.close();
    if (cb) cb(result);
    if (tip) new Notice(`抖音抓取：${tip}`, 6000);
  }

  onClose() {
    if (this.timer) clearTimeout(this.timer);
    if (this.hardTimer) clearTimeout(this.hardTimer);
    if (this.wv) { try { this.wv.remove(); } catch (e) { /* ignore */ } this.wv = null; }
    this.contentEl.empty();
    if (!this.done) {
      this.done = true;
      const cb = this.onDone;
      this.onDone = null;
      if (cb) cb(null);
    }
  }
}

/* ============================ 主插件 ============================ */

class VideoNoteStudio extends Plugin {
  async onload() {
    ACTIVE_PLUGIN = this;
    await this.loadSettings();
    // 播放位置单独存文件（每 5 秒更新一次，不该反复重写整个 data.json）
    this.ensureProgressLoaded().catch(() => {});
    this.noteIndex = new Map();
    this.pendingUrl = null;

    this.registerView(VIEW_TYPE_PLAYER, (leaf) => new VideoPlayerView(leaf, this));
    this.registerMarkdownCodeBlockProcessor("vns-player", (source, el) => {
      this.renderNotePlayer(String(source || "").trim(), el);
    });
    this.registerObsidianProtocolHandler("vns", (params) => this.handleVnsProtocol(params));
    this.setupBiliReferer();
    this.bridgePath = this.resolveBridgePath();
    this.ensureBridgeFile();
    this.registerSourceClick();
    // 先把笔记渲染出来，再开右侧播放器（400ms 防抖）：两件事不再抢主线程
    this.registerEvent(this.app.workspace.on("file-open", (file) => {
      clearTimeout(this._autoOpenTimer);
      this._autoOpenTimer = setTimeout(() => {
        if (this.app.workspace.getActiveFile() !== file) return;
        this.maybeAutoOpenPlayer(file).catch((e) => console.debug("[vns] 自动打开播放器失败", e));
      }, 400);
    }));
    this.addRibbonIcon("play-circle", "打开视频播放器", () => this.openPlayer());    this.addSettingTab(new VnsSettingTab(this.app, this));
    this.addRibbonIcon("bookmark", "我的收藏：选片生成笔记（抖音 / B站）", () => { this.openFavHub(); });

    const cmd = (id, name, fn) => this.addCommand({ id, name, callback: () => { this.recordHabit(id); Promise.resolve(fn()).catch((e) => this.fail(e)); } });

    cmd("open-player", "打开视频播放器窗口", () => this.openPlayer());
    cmd("import-link", "贴链接生成笔记", () => this.importLinkPrompt());
    cmd("import-clipboard", "从剪贴板链接生成笔记", async () => {
      const text = await navigator.clipboard.readText();
      await this.importLinkAuto(text.trim());
    });
    cmd("add-timestamp", "给当前笔记打时间戳", () => this.timestampToNote());
    cmd("capture-frame", "截取当前帧写入笔记", () => {
      const leaf = this.app.workspace.getLeavesOfType(VIEW_TYPE_PLAYER)[0];
      if (leaf && leaf.view instanceof VideoPlayerView) return leaf.view.captureFrame();
      new Notice("先打开视频播放器并加载一个视频", 5000);
    });
    cmd("video-index", "生成视频笔记索引页", () => this.buildVideoNoteIndex());
    cmd("export-anki", "把当前笔记的金句导出为 Anki CSV", () => this.exportQuotesToAnki());
    cmd("ask-video", "就当前视频提问（基于逐字稿）", () => this.askAboutVideo());
    cmd("summarize-note", "用模型总结当前笔记", () => this.summarizeCurrentNote());
    cmd("translate-note", "把当前笔记翻译成中文", () => this.translateCurrentNote());
    cmd("ocr-image", "图片 OCR 转笔记", () => this.ocrPrompt());
    cmd("visual-note", "用画面生成笔记（无音轨视频）", () => {
      const leaf = this.app.workspace.getLeavesOfType(VIEW_TYPE_PLAYER)[0];
      const view = leaf && leaf.view;
      if (!view || !view.link) { new Notice("先打开视频播放器并加载一个视频", 6000); return; }
      return view.runVisualNote();
    });
    cmd("subtitle-note", "字幕转写生成笔记（画面烧字幕的视频）", () => {
      const leaf = this.app.workspace.getLeavesOfType(VIEW_TYPE_PLAYER)[0];
      const view = leaf && leaf.view;
      if (!view || !view.link) { new Notice("先打开视频播放器并加载一个视频", 6000); return; }
      return view.runSubtitleNote();
    });
    cmd("make-canvas", "把当前笔记拆成 Canvas 白板", () => this.canvasFromActiveNote());
    cmd("distill-book", "拆书：书籍转章节笔记", () => this.distillBookPrompt());
    cmd("enrich-clippings", "补全 Clippings 里的视频剪藏", () => this.enrichClippings());
    cmd("write-habits", "AI 分析我的使用习惯（生成一篇笔记）", () => this.writeHabitNote());
    cmd("open-fav-hub", "我的收藏：打开选片界面（抖音 / B站）", () => this.openFavHub());
    cmd("open-fav-gallery", "抖音收藏：打开选片界面", () => this.openFavGallery());
    cmd("open-bili-fav", "B站收藏夹：打开选片界面", () => this.openBiliFav());
    cmd("upgrade-douyin-notes", "抖音笔记：为正文补播放器", () => this.upgradeDouyinNotes());
    cmd("sync-douyin-fav", "抖音：一键同步收藏（自动最近 N 条）", () => this.openFavSync());
    cmd("douyin-cookie", "抖音：打开页面抓取 Cookie", async () => {
      const r = await this.probeDouyinCookies();
      new Notice(r && r.cookie ? `抖音 Cookie 已更新（${this.douyinCookieInfo()}）` : "没抓到 Cookie，试试在窗口里登录一次", 8000);
    });

    this.app.workspace.onLayoutReady(() => {
      this.rebuildIndex();
      this.maybeAutoSyncFavorites();
      // 全新安装：第一次打开弹一次欢迎页（老用户 loadSettings 已把 onboarded 置真）
      if (this.settings.onboarded === false) {
        setTimeout(() => {
          try { new VnsWelcomeModal(this.app, this).open(); } catch (e) { console.debug("[vns] 欢迎页失败", e); }
        }, 1800);
      }
      // 稍等启动稳定后预热收藏页：等用户真去点选片时，页面已经登录好了
      setTimeout(() => { try { this.warmFavWebviews(); } catch (e) { /* ignore */ } }, 8000);
      // 预热「取直链」用的隐藏 webview：之后打开笔记只花一次 fetch 的时间
      setTimeout(() => { this.ensureHiddenWv().catch(() => {}); }, 4000);
    });
    this.registerInterval(window.setInterval(() => this.maybeTimerSync(), 60 * 1000));
    this.registerEvent(this.app.vault.on("rename", (f, old) => this.reindexFile(f, old)));
  }

  onunload() {
    // 官方指南：不要在 onunload 里 detachLeavesOfType——用户更新插件时 leaf 会被原地重建
    if (this._usageTimer) clearTimeout(this._usageTimer);
    if (this._summaryCacheTimer) clearTimeout(this._summaryCacheTimer);
    // 播放位置有 5 秒合并写窗口，卸载前补一次，别丢了最后那段
    if (this._progressTimer) { clearTimeout(this._progressTimer); this._progressTimer = 0; }
    try { this.flushProgress(); } catch (e) { /* ignore */ }
    // 常驻转录 worker 占着 2–3 GB 显存，卸载时一定收掉
    if (this._asrIdleTimer) { clearTimeout(this._asrIdleTimer); this._asrIdleTimer = 0; }
    try { this.stopAsrWorker(); } catch (e) { /* ignore */ }
    if (ACTIVE_PLUGIN === this) ACTIVE_PLUGIN = null;
    if (this._habitTimer) clearTimeout(this._habitTimer);
    try { if (this._favCacheT) clearTimeout(this._favCacheT); } catch (e) { /* ignore */ }
    try {
      if (this._favHost && this._favHost.isConnected) this._favHost.remove();
    } catch (e) { /* ignore */ }
    this._favHost = null;
    this._favWv = null;
    this._favFwv = null;
    this._favSignerOk = false;
    this._favFwvOk = false;
    // 隐藏的抖音 webview 带着登录态，禁用插件必须一起撤掉
    try { if (this._hwvBox && this._hwvBox.isConnected) this._hwvBox.remove(); } catch (e) { /* ignore */ }
    this._hwvBox = null;
    this._hwv = null;
    this._hwvOk = false;
    // 转录 / yt-dlp 子进程不杀会继续跑几分钟，large-v3 要吃掉几个 G 内存
    try { killAllProcs(); } catch (e) { /* ignore */ }
    // 本机媒体服务：register 里的清理已覆盖，这里再兜一次（含 keep-alive 存量连接）
    try {
      if (this._mediaProxy) {
        this._mediaProxy.closeAllConnections?.();
        this._mediaProxy.close();
      }
    } catch (e) { /* ignore */ }
    this._mediaProxy = null;
    this._mediaProxyPort = 0;
    this._mediaProxyReady = null;
    // pdf.js worker 的 Blob URL
    try { if (this._pdfWorkerUrl) URL.revokeObjectURL(this._pdfWorkerUrl); } catch (e) { /* ignore */ }
    this._pdfWorkerUrl = null;
    this._pdfjsLib = null;
    this._pdfViewerMod = null;
    try { if (this._biliFavTimer) clearTimeout(this._biliFavTimer); } catch (e) { /* ignore */ }
    try { if (this._biliFavT) clearTimeout(this._biliFavT); } catch (e) { /* ignore */ }
  }

  resolveBridgePath() {
    try {
      const fs = nodeFs;
      const adapter = this.app.vault.adapter;
      const base = adapter && typeof adapter.getBasePath === "function" ? adapter.getBasePath() : null;
      const cfg = this.app.vault.configDir || ".obsidian";
      const candidates = [];
      if (base) candidates.push(nodePath.join(base, cfg, "plugins", this.manifest.id, "asr_bridge.py"));
      if (this.manifest.dir) {
        if (base && !nodePath.isAbsolute(this.manifest.dir)) {
          candidates.push(nodePath.join(base, this.manifest.dir, "asr_bridge.py"));
        }
        candidates.push(nodePath.resolve(this.manifest.dir, "asr_bridge.py"));
      }
      for (const c of candidates) {
        try { if (fs.existsSync(c)) return c; } catch (e) { /* ignore */ }
      }
      console.debug("[vns] 没找到 asr_bridge.py，候选路径：", candidates);
      return candidates[0] || "";
    } catch (e) {
      console.debug("[vns] 解析 bridge 路径失败", e);
      return "";
    }
  }

  /**
   * 用内嵌的 asr_bridge.py 覆盖磁盘上的旧副本。
   * 社区插件更新只会下载 main.js/manifest/styles，不会带 asr_bridge.py，
   * 旧副本留在插件目录里就会和新 main.js 传的参数对不上（例如 --media-url）。
   */
  ensureBridgeFile() {
    const p = this.bridgePath;
    if (!p) return "";
    try {
      const fs = nodeFs;
      const embedded = Buffer.from(ASR_BRIDGE_B64, "base64").toString("utf8");
      let cur = "";
      try { cur = fs.readFileSync(p, "utf8"); } catch (e) { cur = ""; }
      if (cur !== embedded) {
        fs.mkdirSync(nodePath.dirname(p), { recursive: true });
        fs.writeFileSync(p, embedded, "utf8");
        console.debug("[vns] asr_bridge.py 已同步到内嵌版本（旧副本被替换）");
      }
      return p;
    } catch (e) {
      console.debug("[vns] 同步 asr_bridge.py 失败", e);
      return "";
    }
  }

  /* ---------- 语音模型下载 / 环境准备 ---------- */

  modelRootDir() {
    try {
      const custom = String(this.settings.modelDir || "").trim();
      if (custom) return nodePath.resolve(custom);
      return nodePath.join(nodeOs.homedir(), ".vns", "models");
    } catch (e) {
      return "";
    }
  }

  localModelDir(model) {
    const root = this.modelRootDir();
    const name = String(model || "small").trim() || "small";
    if (!root) return "";
    try { return nodePath.join(root, `faster-whisper-${name}`); } catch (e) { return ""; }
  }

  localModelDirReady(model) {
    const dir = this.localModelDir(model);
    if (!dir) return false;
    try {
      const st = nodeFs.statSync(nodePath.join(dir, "model.bin"));
      return st.size > 1024 * 1024;
    } catch (e) {
      return false;
    }
  }

  /** faster-whisper 自己下到 HF 缓存里的权重也算“能用”，避免让人重复下 3 GB */
  hfCachedModel(model) {
    const name = String(model || "small").trim() || "small";
    const fs = nodeFs;
    const hubDirs = [];
    const envHub = String(process.env.HF_HUB_CACHE || process.env.HUGGINGFACE_HUB_CACHE || "").trim();
    if (envHub) hubDirs.push(envHub);
    const envHome = String(process.env.HF_HOME || "").trim();
    if (envHome) hubDirs.push(nodePath.join(envHome, "hub"));
    try { hubDirs.push(nodePath.join(nodeOs.homedir(), ".cache", "huggingface", "hub")); } catch (e) { /* ignore */ }
    const repo = `models--Systran--faster-whisper-${name}`;
    for (const hub of hubDirs) {
      try {
        const snapRoot = nodePath.join(hub, repo, "snapshots");
        for (const snap of fs.readdirSync(snapRoot)) {
          try {
            if (fs.statSync(nodePath.join(snapRoot, snap, "model.bin")).size > 1024 * 1024) return true;
          } catch (e) { /* ignore */ }
        }
      } catch (e) { /* ignore */ }
    }
    return false;
  }

  modelDirBytes(model) {
    const dir = this.localModelDir(model);
    if (!dir) return 0;
    let total = 0;
    try {
      const fs = nodeFs;
      for (const f of fs.readdirSync(dir)) {
        try { total += fs.statSync(nodePath.join(dir, f)).size; } catch (e) { /* ignore */ }
      }
    } catch (e) { /* ignore */ }
    return total;
  }

  modelStatusText(model) {
    const name = String(model || "small").trim() || "small";
    if (this.localModelDirReady(name)) {
      const mb = Math.round(this.modelDirBytes(name) / 1048576);
      return `当前模型 ${name}：已下载并启用（${mb} MB）`;
    }
    if (this.hfCachedModel(name)) {
      return `当前模型 ${name}：已在 faster-whisper 缓存中，可直接转录（不必重复下载）`;
    }
    const hint = VOICE_MODEL_HINT[name];
    return `当前模型 ${name}：尚未下载${hint ? `（约 ${hint} MB）` : ""}，首次转录会自动联网拉取，也可点右边「下载模型」提前下好`;
  }

  async hfModelFiles(model) {
    const name = String(model || "small").trim() || "small";
    const id = `Systran/faster-whisper-${name}`;
    const order = ["config.json", "model.bin", "tokenizer.json", "vocabulary.txt", "vocabulary.json", "preprocessor_config.json"];
    try {
      const r = await requestUrl({ url: `https://hf-mirror.com/api/models/${id}`, method: "GET", throw: false });
      const j = (r && r.json) || {};
      const names = (j.siblings || []).map((x) => x && x.rfilename).filter((n) => n && n.indexOf("/") < 0);
      if (names.length) {
        const picked = order.filter((n) => names.indexOf(n) >= 0);
        const extra = names.filter((n) => picked.indexOf(n) < 0 && /\.(json|txt)$/.test(n));
        return picked.concat(extra);
      }
    } catch (e) { /* 接口不通时用兜底清单，缺的文件按 404 跳过 */ }
    return ["config.json", "model.bin", "tokenizer.json", "vocabulary.txt", "vocabulary.json", "preprocessor_config.json"];
  }

  downloadFileStream(url, dest, opts) {
    const o = opts || {};
    const fs = nodeFs;
    const httpsMod = require("https");
    const httpMod = require("http");
    fs.mkdirSync(nodePath.dirname(dest), { recursive: true });
    let start = 0;
    try { start = fs.statSync(dest).size; } catch (e) { start = 0; }
    const onProgress = typeof o.onProgress === "function" ? o.onProgress : () => {};
    const isCancelled = typeof o.isCancelled === "function" ? o.isCancelled : () => false;
    return new Promise((resolve, reject) => {
      let settled = false;
      const fail = (e) => { if (settled) return; settled = true; reject(e instanceof Error ? e : new Error(String(e))); };
      const done = (v) => { if (settled) return; settled = true; resolve(v); };
      const go = (target, hops) => {
        if (isCancelled()) return fail(new Error("已取消"));
        const mod = String(target).indexOf("http:") === 0 ? httpMod : httpsMod;
        const headers = {
          "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
          Accept: "*/*",
        };
        if (start > 0) headers.Range = `bytes=${start}-`;
        const req = mod.get(target, { headers }, (res) => {
          const code = Number(res.statusCode) || 0;
          if (code >= 300 && code < 400 && res.headers.location) {
            res.resume();
            if (hops <= 0) return fail(new Error("下载地址重定向太多次"));
            let next = "";
            try { next = new URL(res.headers.location, target).toString(); } catch (e) { return fail(new Error("下载地址无效")); }
            return go(next, hops - 1);
          }
          if (code === 416) { res.resume(); return done({ bytes: start, total: start, skipped: true }); }
          if (code !== 200 && code !== 206) {
            res.resume();
            return fail(new Error(`HTTP ${code}`));
          }
          const resumed = code === 206 && start > 0;
          const cr = String(res.headers["content-range"] || "");
          const total = resumed ? Number(cr.split("/")[1]) || 0 : Number(res.headers["content-length"]) || 0;
          const out = fs.createWriteStream(dest, { flags: resumed ? "a" : "w" });
          let got = resumed ? start : 0;
          let lastTick = 0;
          let lastBytes = 0;
          let speed = 0;
          out.on("error", (e) => fail(e));
          res.on("error", (e) => fail(e));
          res.on("data", (chunk) => {
            if (isCancelled()) {
              try { req.destroy(); } catch (e) { /* ignore */ }
              try { out.destroy(); } catch (e) { /* ignore */ }
              return fail(new Error("已取消"));
            }
            if (!out.write(chunk)) {
              res.pause();
              out.once("drain", () => { try { res.resume(); } catch (e) { /* ignore */ } });
            }
            got += chunk.length;
            const now = Date.now();
            if (now - lastTick > 400) {
              speed = Math.round(((got - lastBytes) * 1000) / Math.max(1, now - lastTick));
              lastTick = now;
              lastBytes = got;
              onProgress({ got, total, speed });
            }
          });
          res.on("end", () => {
            out.end(() => {
              if (total > 0 && got < total) return fail(new Error(`下载不完整（${got}/${total} 字节）`));
              onProgress({ got, total, speed, done: true });
              done({ bytes: got, total });
            });
          });
        });
        req.on("error", (e) => fail(e));
        req.setTimeout(Number(o.timeoutMs) || 10 * 60 * 1000, () => {
          try { req.destroy(); } catch (e) { /* ignore */ }
          fail(new Error("下载超时"));
        });
      };
      go(url, 6);
    });
  }

  async prepareVoiceModel(model, opts) {
    const o = opts || {};
    const fs = nodeFs;
    const name = String(model || "small").trim() || "small";
    const dir = this.localModelDir(name);
    if (!dir) throw new Error("模型目录不可用，请检查「模型存放目录」设置");
    fs.mkdirSync(dir, { recursive: true });
    const files = await this.hfModelFiles(name);
    const hintMB = VOICE_MODEL_HINT[name] || 0;
    const report = (p) => { if (typeof o.onProgress === "function") o.onProgress(p); };
    let finished = 0;
    for (let i = 0; i < files.length; i += 1) {
      if (typeof o.isCancelled === "function" && o.isCancelled()) throw new Error("已取消");
      const f = files[i];
      const dest = nodePath.join(dir, f);
      const url = `https://hf-mirror.com/Systran/faster-whisper-${name}/resolve/main/${encodeURIComponent(f)}`;
      const base = finished;
      try {
        const r = await this.downloadFileStream(url, dest, {
          isCancelled: o.isCancelled,
          onProgress: (p) => report({
            file: f,
            fileIndex: i,
            fileCount: files.length,
            fileBytes: p.got,
            fileTotal: p.total,
            got: base + p.got,
            speed: p.speed,
            hintMB,
          }),
        });
        finished = base + (Number(r && r.bytes) || 0);
      } catch (e) {
        if (/HTTP 404/.test(String((e && e.message) || e))) {
          report({ file: f, skipped: true, got: finished, hintMB });
          continue;
        }
        throw e;
      }
    }
    if (!this.localModelDirReady(name)) throw new Error("下载结束但没找到可用的 model.bin，请重试");
    report({ done: true, got: finished, hintMB });
    return { dir, bytes: finished };
  }

  /**
   * pip 安装转录依赖。gpu=true 时装 CUDA 运行库（可选，约 1 GB）。
   * 默认先走官方源，失败再用清华镜像重试一次。
   */
  async installAsrDeps(gpu, opts) {
    const pkgs = gpu
      ? ["nvidia-cublas-cu12", "nvidia-cudnn-cu12", "nvidia-cuda-nvrtc-cu12"]
      : ((opts && opts.ytDlpOnly) ? ["yt-dlp"] : ["faster-whisper", "opencc-python-reimplemented", "yt-dlp"]);
    const mirror = "https://pypi.tuna.tsinghua.edu.cn/simple";
    let lastErr = null;
    for (const bin of this.pythonCandidates()) {
      try {
        try {
          return await runProcess(bin, ["-m", "pip", "install", "--upgrade", ...pkgs], undefined, 20 * 60 * 1000);
        } catch (e) {
          lastErr = e;
          return await runProcess(bin, ["-m", "pip", "install", "--upgrade", "-i", mirror, ...pkgs], undefined, 20 * 60 * 1000);
        }
      } catch (e) {
        lastErr = e;
        if (/ENOENT|无法运行|not found|不是内部或外部命令/i.test(String((e && e.message) || e))) continue;
        break;
      }
    }
    throw lastErr || new Error("没找到可用的 Python，请先在设置里填对「Python 路径」");
  }

  /** 装本地 OCR（rapidocr-onnxruntime）：字幕转写用它就不花 token */
  async installOcrDeps() {
    const mirror = "https://pypi.tuna.tsinghua.edu.cn/simple";
    let lastErr = null;
    for (const bin of this.pythonCandidates()) {
      try {
        this._localOcrOk = undefined;   // 装完重新探测
        try {
          return await runProcess(bin, ["-m", "pip", "install", "--upgrade", "rapidocr-onnxruntime"], undefined, 15 * 60 * 1000);
        } catch (e) {
          lastErr = e;
          return await runProcess(bin, ["-m", "pip", "install", "--upgrade", "-i", mirror, "rapidocr-onnxruntime"], undefined, 15 * 60 * 1000);
        }
      } catch (e) {
        lastErr = e;
        if (/ENOENT|无法运行|not found|不是内部或外部命令/i.test(String((e && e.message) || e))) continue;
        break;
      }
    }
    throw lastErr || new Error("没找到可用的 Python，请先在设置里填对「Python 路径」");
  }

  /** yt-dlp 可执行文件：自定义路径 → PATH 默认名 → Python 的 Scripts 目录（pip 装的那份） */  ytDlpCmd() {
    const fs = nodeFs;
    const custom = String(this.settings.ytDlpPath || "").trim();
    const isFile = (p) => { try { return fs.statSync(p).isFile(); } catch (e) { return false; } };
    if (custom && (custom.indexOf("/") >= 0 || custom.indexOf("\\") >= 0)) return custom;
    const cands = [];
    for (const py of this.pythonCandidates()) {
      if (!py || py === "py" || py === "python3" || py === "python") continue;
      try {
        const dir = nodePath.dirname(py);
        cands.push(nodePath.join(dir, "Scripts", "yt-dlp.exe"));
        cands.push(nodePath.join(dir, "yt-dlp.exe"));
        cands.push(nodePath.join(dir, "..", "Scripts", "yt-dlp.exe"));
      } catch (e) { /* ignore */ }
    }
    for (const c of cands) {
      try { if (isFile(c)) return nodePath.normalize(c); } catch (e) { /* ignore */ }
    }
    return custom || "yt-dlp";
  }

  pythonCandidates() {
    const list = [this.settings.pythonPath, "python", "python3", "py"];
    try {
      const fs = nodeFs;
      const roots = [
        process.env.LOCALAPPDATA && nodePath.join(process.env.LOCALAPPDATA, "Programs", "Python"),
        "C:\\Python312",
        "C:\\Python311",
        "C:\\Program Files\\Python312",
      ].filter(Boolean);
      for (const root of roots) {
        if (!fs.existsSync(root)) continue;
        for (const d of fs.readdirSync(root)) {
          const exe = nodePath.join(root, d, "python.exe");
          try { if (fs.existsSync(exe)) list.push(exe); } catch (e) { /* ignore */ }
        }
      }
    } catch (e) { /* ignore */ }
    return [...new Set(list.filter(Boolean))];
  }

  async loadSettings() {
    const raw = await this.loadData();
    this.settings = Object.assign({}, DEFAULT_SETTINGS, raw);
    // 密钥字段：磁盘只存密文，内存里用明文；老版本留下的明文配置在下次保存时自动换成密文
    this.secretStatus = { available: !!getSafeStorage(), migrated: false, failed: false };
    for (const f of SECRET_FIELDS) {
      const v = this.settings[f];
      if (!v) continue;
      if (isEncryptedSecret(v)) {
        const plain = decryptSecret(v);
        if (plain === null) { this.settings[f] = ""; this.secretStatus.failed = true; }
        else this.settings[f] = plain;
      } else {
        this.secretStatus.migrated = true;   // 明文：内存留着用，落盘时加密
      }
    }
    if (this.secretStatus.migrated) this.saveSettings().catch(() => {});
    // 1.2.2：旧内置笔记模板（带章节 + 行动清单）一次性换成新模板
    if (migratePromptTemplates(this.settings)) this.saveSettings().catch(() => {});
    // 0.9.42：只有「全新安装」才弹欢迎页；老用户升级上来不打扰（把 onboarded 直接置真）
    if (this.settings.onboarded === undefined) {
      const isFresh = !raw || Object.keys(raw || {}).length <= 3;
      this.settings.onboarded = !isFresh;
    }
    // 0.9.10 起收藏笔记按收藏夹分类直接落在库根目录，旧的默认目录「抖音收藏」按未设置处理
    if (this.settings.favFolder === "抖音收藏") this.settings.favFolder = "";
    // 0.9.35：内置 PDF 阅读器改成在插件里直接渲染，0.9.34 默认关掉的配置一次性打开
    if (this.settings.pdfEmbeddedMigrated !== true) {
      this.settings.pdfEmbedded = true;
      this.settings.pdfEmbeddedMigrated = true;
      this.saveSettings().catch(() => {});
    }
    // 0.9.25：三类入口统一用原生播放器，老配置里的 biliNative=false 迁移成 true（只做一次）
    if (this.settings.biliNativeMigrated !== true) {
      this.settings.biliNative = true;
      this.settings.biliNativeMigrated = true;
      this.saveSettings().catch(() => {});
    }
    this._coverIndex = null;
    this.loadCoverIndex().catch(() => {});
    await this.applyBiliCookies();
  }
  async saveSettings() {
    const data = Object.assign({}, this.settings);
    for (const f of SECRET_FIELDS) {
      const v = this.settings[f];
      if (!v) { data[f] = ""; continue; }
      if (isEncryptedSecret(v)) { data[f] = v; continue; }
      const enc = encryptSecret(v);
      if (!enc) {
        if (this.secretStatus) this.secretStatus.available = false;
        if (SECRET_DROP_IF_UNSAFE.has(f)) {
          // 拿不到系统钥匙串：API Key 宁可不落盘（重新输一次就好），只在本进程内存里生效
          delete data[f];
          if (!this._secretWarned) {
            this._secretWarned = true;
            new Notice("当前环境拿不到系统钥匙串，API Key 没有写入磁盘（只在本次运行有效）", 12000);
          }
        } else {
          // Cookie 类：拿不到钥匙串就照旧存明文，别把登录态悄悄弄丢
          data[f] = v;
          console.debug("[vns] 拿不到系统钥匙串，Cookie 以明文落盘", f);
        }
        continue;
      }
      data[f] = enc;
    }
    await this.saveData(data);
  }

  fail(e) {
    console.error("[video-note-studio]", e);
    new Notice(`出错了：${e && e.message ? e.message : e}`, 8000);
  }

  /* ---------- 播放器 ---------- */
  async openPlayer(silent) {
    let leaf = this.app.workspace.getLeavesOfType(VIEW_TYPE_PLAYER)[0];
    if (!leaf) {
      const mode = "split";   // 播放器固定分屏打开（原设置项已删除）
      leaf = this.app.workspace.getLeaf(mode);
      await leaf.setViewState({ type: VIEW_TYPE_PLAYER, active: !silent });
    }
    if (!silent) this.app.workspace.revealLeaf(leaf);
    return leaf;
  }

  /** 打开笔记时自动加载对应内容：视频进播放器，网页文章在右侧打开阅读视图 */
  async maybeAutoOpenPlayer(file) {
    if (!this.settings.autoOpenPlayerOnNote) return;
    if (!(file instanceof TFile) || file.extension !== "md") return;
    let fm = null;
    try {
      const cache = this.app.metadataCache.getFileCache(file);
      fm = cache && cache.frontmatter;
    } catch (e) { /* ignore */ }
    const raw = fm && (fm.source || fm.Source || fm.url);
    if (!raw) return;
    const video = this.resolveVideoUrl(String(raw));
    const article = video ? null : this.resolveArticleUrl(String(raw));
    const url = video || article;
    if (!url) return;
    // 同一篇笔记 + 同一链接只自动加载一次，避免来回切标签页时反复重载
    if (this._autoOpenedFor === file.path && this._autoOpenedUrl === url) return;
    this._autoOpenedFor = file.path;
    this._autoOpenedUrl = url;
    if (article) await this.openArticleReader(url, { silent: true });
    else await this.playVideoUrl(url, { silent: true });
  }

  /** 设置页「测试直链」：把 B站 解析链路每步结果都报出来 */
  async diagnoseBiliStream() {
    const lines = [];
    lines.push(`Referer 注入: ${this._biliRefererOk ? "✅ 已安装" : "❌ 未安装"}`);
    lines.push(`B站 登录: ${this.hasBiliLogin() ? "✅ 已登录" : "未登录（游客最高 480P 左右）"}`);
    const testLink = { kind: "bilibili", id: "BV1nZpd6nEsF", page: 1, url: "https://www.bilibili.com/video/BV1nZpd6nEsF" };
    try {
      const view = await this.requestJson(`https://api.bilibili.com/x/web-interface/view?bvid=${testLink.id}`, this.biliHeaders());
      lines.push(`view API: code=${view.code} cid=${view.data ? view.data.cid : "?"}`);
      if (view.code !== 0) { lines.push(`  msg=${view.message || ""}`); return lines.join("\n"); }
      const s = await this.resolveBiliStream(testLink);
      lines.push(`playurl: mode=${s.mode} current=${s.current}`);
      lines.push(`可选画质: ${s.qualities.map((q) => `${q.label}${q.available === false ? "(不可用)" : ""}`).join(" / ")}`);
      if (s.mode === "dash") {
        const pick = this.pickDashStream(s, s.current);
        lines.push(`选中流: qn=${pick.qn} ${pick.width}x${pick.height}`);
        lines.push(`video host=${pick.videoUrl ? new URL(pick.videoUrl).host : "无"}`);
        lines.push(`audio host=${pick.audioUrl ? new URL(pick.audioUrl).host : "无"}`);
      }
    } catch (e) {
      lines.push(`❌ 失败: ${e.message}`);
    }
    return lines.join("\n");
  }

  async testBridge() {
    if (!cp) return "当前环境起不了外部进程（仅桌面版）";
    for (const bin of this.pythonCandidates()) {
      try {
        const out = await runProcess(bin,
          ["-c", "import sys,faster_whisper,opencc;print('ok python',sys.version.split()[0],'faster-whisper',faster_whisper.__version__,'OpenCC 就绪')"],
          nodeOs.tmpdir(), 60000);
        return `${bin} 可用 → ${out.trim()}`;
      } catch (e) {
        if (!/ENOENT|not found|不是内部或外部命令/i.test(e.message)) return `${bin} 不可用 → ${e.message}`;
      }
    }
    return "找不到可用的 Python，请把「Python 路径」填成 python.exe 的完整路径";
  }

  /** 探测 faster-whisper / opencc 是否已安装（结果缓存 60s，避免每次重渲染都起 Python） */
  async checkAsrDeps() {
    const now = Date.now();
    if (this._asrDepsCheck && now - this._asrDepsCheck.at < 60 * 1000) return this._asrDepsCheck.res;
    const probe = "import json,importlib;r={}\nfor m in ('faster_whisper','opencc'):\n    try:\n        mod=importlib.import_module(m);r[m]=getattr(mod,'__version__','')or 'ok'\n    except Exception:\n        r[m]=None\nprint(json.dumps(r))";
    let ret = null;
    for (const bin of this.pythonCandidates()) {
      try {
        const out = await runProcess(bin, ["-c", probe], nodeOs.tmpdir(), 30000);
        let parsed = {};
        try { parsed = JSON.parse(String(out).trim().split(/\r?\n/).pop() || "{}"); } catch (e) { /* ignore */ }
        ret = { ok: true, python: bin, fasterWhisper: parsed.faster_whisper || null, opencc: parsed.opencc || null };
        break;
      } catch (e) {
        if (/ENOENT|not found|cannot find|找不到|was not found|不是内部或外部命令/i.test(String((e && e.message) || e))) continue;
        ret = { ok: false, python: bin, fasterWhisper: null, opencc: null, err: String((e && e.message) || e).slice(-200) };
        break;
      }
    }
    if (!ret) ret = { ok: false, python: null, fasterWhisper: null, opencc: null };
    this._asrDepsCheck = { at: now, res: ret };
    return ret;
  }

  /**
   * 环境体检：把「需要额外下载/安装的东西」逐项探一遍，给「下载中心」窗口画状态框。
   * 每一项都是 { id, name, ok, detail, hint, action }，action 用来渲染对应按钮。
   */
  async collectEnvStatus() {
    const rows = [];
    const push = (id, name, ok, detail, extra) => rows.push({ id, name, ok: !!ok, detail: detail || "", ...(extra || {}) });

    // 1) Python
    let py = null;
    let pyVer = "";
    for (const cand of this.pythonCandidates()) {
      try {
        const out = await runProcess(cand, ["-V"], undefined, 8000);
        const m = String(out).match(/Python\s+([\d.]+)/i);
        if (m) { py = cand; pyVer = m[1]; break; }
      } catch (e) { /* 试下一个候选 */ }
    }
    push("python", "Python 解释器（转录需要）", !!py,
      py ? `${py} · ${pyVer}` : "没找到可用的 Python（不影响播放/笔记，只影响本地转录）",
      { desc: "本地转录要用（不影响播放与笔记）", action: py ? null : "pythonPath" });

    // 2) faster-whisper / opencc
    let st = null;
    try { st = await this.checkAsrDeps(); } catch (e) { st = null; }
    const depText = (v) => (v ? `已安装${v && v !== "ok" ? " " + v : ""}` : "未安装");
    push("faster-whisper", "faster-whisper", !!(st && st.fasterWhisper),
      st ? depText(st.fasterWhisper) : "未检测（点「重新检测」）", { desc: "本地转录引擎（Python 包）", action: "installDeps" });
    push("opencc", "opencc（简繁统一）", !!(st && st.opencc),
      st ? depText(st.opencc) : "未检测", { desc: "简繁统一（Python 包）", action: "installDeps" });

    // 3) Whisper 语音模型
    const model = String(this.settings.asrModel || "small").trim() || "small";
    const hasModel = this.localModelDirReady(model) || this.hfCachedModel(model);
    let modelDetail = `未下载（约 ${VOICE_MODEL_HINT[model] || "?"} MB，点右边可提前下）`;
    if (this.localModelDirReady(model)) modelDetail = `已下载到本地模型目录（${Math.round(this.modelDirBytes(model) / 1048576)} MB）`;
    else if (this.hfCachedModel(model)) modelDetail = "已在 faster-whisper 缓存里，可直接转录";
    push("model", `Whisper 模型 ${model}`, hasModel, modelDetail, { desc: "语音模型权重，越大越准也越慢", action: "downloadModel" });

    // 4) yt-dlp（抓字幕/音频；不装也能用 B站字幕以外的路径）
    const ytBin = this.ytDlpCmd();
    let ytOk = false;
    let ytDetail = "";
    try {
      const out = await runProcess(ytBin, ["--version"], undefined, 10000);
      const v = String(out || "").trim().split(/\r?\n/)[0];
      ytOk = !!v;
      ytDetail = ytOk ? `${v}（${ytBin}）` : "没拿到版本号";
    } catch (e) {
      ytDetail = "没找到 yt-dlp：不影响播放，只影响抓 YouTube/B站 音频与无字幕视频";
    }
    push("ytdlp", "yt-dlp（抓字幕 / 音频）", ytOk, ytDetail, { desc: "抓平台字幕 / 音频", action: "installYtDlp" });

    // 5) 转录桥接脚本（内嵌，重启会自己释放）
    let bridgeOk = false;
    try { bridgeOk = !!this.bridgePath && nodeFs.existsSync(this.bridgePath); } catch (e) { bridgeOk = false; }
    push("bridge", "asr_bridge.py（内置脚本）", bridgeOk,
      bridgeOk ? this.bridgePath : "缺失：重启插件会自动重新释放", { desc: "内置转录脚本，重启自动释放", optional: true });

    // 6) PDF 阅读器资源（内嵌，不用下载）
    push("pdfjs", "PDF 阅读器资源（pdf.js）", true, "已内嵌进 main.js，解包到临时目录即可，无需联网", { desc: "内嵌阅读器资源，无需下载", optional: true });

    // 7) 模型 API / magpie
    const llmOk = this.hasLlm();
    push("llm", this.settings.magpieEnabled ? "模型路由（magpie 网关）" : "模型 API", llmOk,
      this.settings.magpieEnabled
        ? (this.settings.magpieBaseUrl || "http://127.0.0.1:3425/v1")
        : (this.settings.llmApiKey ? `已配置 ${this.settings.llmModel || ""}` : "未配置：摘要/翻译/深度笔记/AI 习惯分析不可用"),
      { desc: "摘要 / 翻译 / 深度笔记 / AI 分析用", action: "llm" });

    // 8) 登录态（抖音/B站 只影响收藏夹）
    const biliOk = !!(this.settings.biliCookies && this.settings.biliCookies.SESSDATA);
    const douyinOk = !!String(this.settings.douyinCookieHeader || "").trim();
    push("accounts", "账号登录（B站 / 抖音）", biliOk || douyinOk,
      `B站：${biliOk ? ((this.settings.biliUser && this.settings.biliUser.uname) || "已登录") : "未登录"} ｜ 抖音：${douyinOk ? "已抓 Cookie" : "未登录"}（只影响「我的收藏」）`,
      { desc: "登录后才能同步收藏夹", optional: true, action: "accounts" });

    return rows;
  }

  /** 点击笔记属性里的 source → 视频走播放器，网页/公众号文章在右侧分栏打开阅读视图 */
  registerSourceClick() {
    // 阅读视图 / 属性面板里的链接点击
    this.registerDomEvent(document, "click", (ev) => {
      const a = ev.target && ev.target.closest ? ev.target.closest("a") : null;
      if (!a) return;
      const href = a.getAttribute("href") || a.getAttribute("data-href") || "";
      if (!href) return;
      const hit = this.resolveSourceUrl(href);
      if (!hit) return;
      // 文章只在 source 属性里拦；笔记正文里的普通链接照旧走 Obsidian 默认行为
      if (["web", "weixin", "netdisk"].includes(hit.kind) && !a.closest('.metadata-property[data-property-key="source"]')) return;
      ev.preventDefault();
      ev.stopPropagation();
      this.openSourceUrl(hit);
    }, true);

    // 属性面板（Properties）里 source 字段的原始文本值，点击也可播 / 也可看正文
    this.registerDomEvent(document, "click", (ev) => {
      const el = ev.target;
      if (!el || !el.closest) return;
      const prop = el.closest(".metadata-property");
      if (!prop) return;
      const key = prop.getAttribute("data-property-key") || "";
      if (key !== "source") return;
      const valueEl = prop.querySelector(".metadata-property-value a, .metadata-property-value");
      const raw = valueEl ? (valueEl.getAttribute("href") || valueEl.textContent || "") : "";
      const hit = this.resolveSourceUrl(raw);
      if (!hit) return;
      ev.preventDefault();
      ev.stopPropagation();
      this.openSourceUrl(hit);
    }, true);
  }

  /** source 链接分类：视频平台交给播放器，网页文章交给阅读视图 */
  resolveSourceUrl(raw) {
    const video = this.resolveVideoUrl(raw);
    if (video) return { url: video, kind: detectLink(video).kind };
    const article = this.resolveArticleUrl(raw);
    return article ? { url: article, kind: detectLink(article).kind } : null;
  }

  openSourceUrl(hit) {
    if (!hit) return;
    if (["web", "weixin", "netdisk"].includes(hit.kind)) return this.openArticleReader(hit.url);
    return this.playVideoUrl(hit.url);
  }

  /** 网页文章：在右侧分栏弹出阅读视图（已有播放器 leaf 就复用，不挤掉当前笔记） */
  async openArticleReader(url, opts) {
    const silent = !!(opts && opts.silent);
    let leaf = this.app.workspace.getLeavesOfType(VIEW_TYPE_PLAYER)[0];
    if (!leaf) {
      leaf = this.app.workspace.getLeaf("split", "vertical");
      // 自动打开（打开笔记时）不要抢焦点，静默建在右侧
      await leaf.setViewState({ type: VIEW_TYPE_PLAYER, active: !silent });
    }
    if (!silent) this.app.workspace.revealLeaf(leaf);
    const view = leaf && leaf.view;
    if (!(view instanceof VideoPlayerView)) return;
    if (view.urlInput) view.urlInput.value = url;
    await view.load(url, 0, { reader: true });
  }

  /** 播放器下方面板的数据（概要 + 时间戳）存放在隐藏目录 .vns/panels */
  panelCacheDir() { return ".vns/panels"; }

  panelKey(link) {
    const raw = (link && (link.id || link.url)) || "x";
    return String(raw).replace(/[^0-9A-Za-z_-]/g, "_").slice(0, 100);
  }

  async savePanelData(link, data) {
    try {
      const adapter = this.app.vault.adapter;
      const dir = this.panelCacheDir();
      if (!(await adapter.exists(dir))) await adapter.mkdir(dir);
      const path = `${dir}/${this.panelKey(link)}.json`;
      await adapter.write(path, JSON.stringify(Object.assign({ url: link.url, updated: Date.now() }, data)));
      // 每个视频一个 JSON（含完整逐字稿），不清理会一直长；顺手收拾，最多 10 分钟跑一次
      if (!this._panelPruneAt || Date.now() - this._panelPruneAt > 10 * 60 * 1000) {
        this._panelPruneAt = Date.now();
        this.prunePanelCache().catch(() => {});
      }
    } catch (e) { console.debug("[vns] 面板数据保存失败", e.message); }
  }

  /** 面板缓存上限：超过 240 个就按修改时间删到 200（删掉的只是播放器下方那点概要/时间戳，重新生成会再写回来） */
  async prunePanelCache() {
    try {
      const adapter = this.app.vault.adapter;
      const dir = this.panelCacheDir();
      if (!(await adapter.exists(dir))) return;
      const listed = await adapter.list(dir);
      const jsons = (listed.files || []).filter((f) => /\.json$/i.test(f));
      if (jsons.length <= 240) return;
      const stats = await Promise.all(jsons.map(async (f) => {
        try { const st = await adapter.stat(f); return { f, t: (st && st.mtime) || 0 }; } catch (e) { return { f, t: 0 }; }
      }));
      stats.sort((a, b) => a.t - b.t);
      for (const it of stats.slice(0, stats.length - 200)) {
        try { await adapter.remove(it.f); } catch (e) { /* 单个删不掉不影响其它 */ }
      }
      console.debug(`[vns] 面板缓存已清理：${jsons.length} → ${stats.length - (stats.length - 200)}`);
    } catch (e) {
      console.debug("[vns] 面板缓存清理失败", e && e.message);
    }
  }

  async loadPanelData(link) {
    try {
      const adapter = this.app.vault.adapter;
      const path = `${this.panelCacheDir()}/${this.panelKey(link)}.json`;
      if (!(await adapter.exists(path))) return null;
      return JSON.parse(await adapter.read(path));
    } catch (e) { return null; }
  }

  /** 从任意 href/文本里还原出视频 URL（兼容 obsidian://、相对链接、裸文本） */
  resolveVideoUrl(raw) {
    let s = String(raw || "").trim();
    if (!s) return null;
    if (s.startsWith("obsidian://")) {
      try {
        const u = new URL(s);
        const target = u.searchParams.get("url") || u.searchParams.get("u") || "";
        s = decodeURIComponent(target);
      } catch (e) { return null; }
    }
    if (/^(bilibili\.com|www\.bilibili\.com|player\.bilibili)/i.test(s)) s = `https://${s}`;
    if (!/^https?:\/\//i.test(s)) return null;
    const kind = detectLink(s).kind;
    if (!["bilibili", "youtube", "douyin", "direct", "short"].includes(kind)) return null;
    return s;
  }

  /** 文章链接（网页 / 公众号 / 网盘）：点击 source 时在右侧阅读视图打开 */
  resolveArticleUrl(raw) {
    let s = String(raw || "").trim();
    if (!s) return null;
    if (s.startsWith("obsidian://")) {
      try {
        const u = new URL(s);
        s = decodeURIComponent(u.searchParams.get("url") || u.searchParams.get("u") || "");
      } catch (e) { return null; }
    }
    if (!/^https?:\/\//i.test(s)) return null;
    return ["web", "weixin", "netdisk"].includes(detectLink(s).kind) ? s : null;
  }

  /** 用播放器 leaf 打开并播放给定链接 */
  async playVideoUrl(url, opts) {
    opts = opts || {};
    const leaf = await this.openPlayer(opts.silent);
    const view = leaf && leaf.view;
    if (!(view instanceof VideoPlayerView)) return;
    if (view.link && view.link.url === url && view.videoEl) return;
    if (view.urlInput) view.urlInput.value = url;
    await view.load(url);
  }

  async handleVnsProtocol(params) {
    // 诊断/自检类命令会把本机信息写到磁盘，必须先在设置里打开「开发诊断模式」。
    // 否则任意 Markdown 链接或外部页面只要拼一个 vns:// 就能触发抓取与落盘。
    const DEBUG_CMDS = new Set(["upgrade", "playerdom", "playerprobe", "folderpage", "folderapi",
      "favswitch", "favopen", "favgen", "favfoldertest", "probe", "selftest", "fav", "diag", "favdiag", "secretset", "perfprobe", "ctlauto", "notectl", "ctlwatch", "ctlstat"]);
    const cmd = (params && params.cmd) || "";
    if (DEBUG_CMDS.has(cmd) && !this.settings.debugMode) {
      new Notice("这是开发诊断命令，请先在「Video Note Studio → 高级」里打开「开发诊断模式」", 6000);
      return;
    }
    if (params && params.cmd === "upgrade") { const r = await this.upgradeDouyinNotes(); try { nodeFs.writeFileSync(nodePath.join(nodeOs.tmpdir(), "vns-upgrade.json"), JSON.stringify(r)); } catch (e) {} return; }
    if (params && params.cmd === "playerdom") { await this.runPlayerDomProbe(); return; }
    if (params && params.cmd === "playerprobe") { await this.runPlayerProbe(params.id); return; }
    if (params && params.cmd === "perfprobe") { await this.runPlayPerfProbe(params.id); return; }
    if (params && params.cmd === "ctlauto") { await this.runCtlAutoProbe(params.u || ""); return; }
    if (params && params.cmd === "notectl") { await this.runNoteCtlProbe(); return; }
    if (params && params.cmd === "ctlstat") { await this.runCtlStat(params.t || "player"); return; }
    if (params && params.cmd === "ctlwatch") { await this.runCtlWatch(params.op || "dump", params.t || "note"); return; }
    if (params && params.cmd === "folderpage") { await this.runFolderPageProbe(); return; }
    if (params && params.cmd === "folderapi") { await this.runFolderApiProbe(); return; }
    if (params && params.cmd === "favswitch") { await this.runFavSwitchSelftest(Number(params.i)); return; }
    if (params && params.cmd === "favopen") { await this.runFavOpenSelftest(Number(params.i)); return; }
    if (params && params.cmd === "favgen") { await this.runFavGenSelftest(Number(params.i), Number(params.k)); return; }
    if (params && params.cmd === "favfoldertest") { await this.runFavFolderSelftest(Number(params.i)); return; }
    if (params && params.cmd === "gallery") { await this.openFavGallery(); return; }
    if (params && params.cmd === "probe") { await this.runProbe(params.u); return; }
    if (params && params.cmd === "selftest") { await this.runSelfTest(); return; }
    if (params && params.cmd === "secretset") {
      // 自检：写入（或清空）API Key，并报告磁盘上到底是密文还是明文
      this.settings.llmApiKey = params.v || "";
      await this.saveSettings();
      const raw = (await this.loadData()) || {};
      const disk = String(raw.llmApiKey || "");
      const ss = getSafeStorage();
      const probe = "vns-probe-" + Date.now();
      const enc = encryptSecret(probe);
      const out = {
        at: new Date().toISOString(),
        codeVersion: "secret-r1",
        safeStorage: !!ss,
        roundtrip: !!enc && decryptSecret(enc) === probe,
        setValue: !!params.v,
        diskEncrypted: isEncryptedSecret(disk),
        diskLen: disk.length,
        diskHasPlain: !!disk && !isEncryptedSecret(disk),
        memLen: String(this.settings.llmApiKey || "").length,
      };
      try {
        writeTmpJson("vns-secret.json", out);
      } catch (e) { /* ignore */ }
      new Notice(out.diskEncrypted ? "密钥已加密落盘" : (out.setValue ? "密钥未落盘，见 vns-secret.json" : "密钥已清空"), 6000);
      return;
    }
    if (params && params.cmd === "favsync") { this.openFavSync({ limit: parseInt(params.l || "0", 10) || undefined, mode: params.mode || undefined }); return; }
    if (params && params.cmd === "fav") { await this.runDouyinFavDiag(params); return; }
    if (params && params.cmd === "diag") { await this.runDouyinDiag(); return; }
    if (params && params.cmd === "import" && params.u) { await this.importLinkAuto(params.u); return; }
    const u = (params && params.u) || "";
    const t = Math.max(0, parseInt((params && params.t) || "0", 10) || 0);
    if (!u) return;
    this.recordHabit("jump-timestamp");
    const leaf = await this.openPlayer();
    const view = leaf && leaf.view;
    if (!(view instanceof VideoPlayerView)) return;
    if (!view.link || view.link.url !== u) {
      if (view.urlInput) view.urlInput.value = u;
      await view.load(u, t);
    } else {
      view.seek(t);
    }
    if (t > 0) new Notice(`已跳转到 ${fmtTime(t)}`, 2000);
  }

  /** 抖音收藏诊断：验证 window.use('webSignUrl') 出签 + listcollection 接口 */
  async runDouyinFavDiag(params) {
    const out = { at: new Date().toISOString(), codeVersion: "fav-diag-r1" };
    const modal = new Modal(this.app);
    const wv = document.createElement("webview");
    wv.setAttribute("partition", DOUYIN_PARTITION);
    wv.setAttribute("src", "https://www.douyin.com/user/self?showTab=favorite_collection");
    wv.style.width = "100%";
    wv.style.height = "100%";
    modal.onOpen = () => {
      modal.contentEl.addClass("vns-douyin-modal");
      modal.contentEl.createEl("h3", { text: "抖音收藏诊断" });
      const box = modal.contentEl.createDiv({ cls: "vns-douyin-frame" });
      box.appendChild(wv);
    };
    modal.onClose = () => { try { wv.remove(); } catch (e) { /* ignore */ } modal.contentEl.empty(); };
    modal.open();
    const script = `(async () => {
  const out = {};
  try {
    out.href = location.href;
    out.useType = typeof window.use;
    const fn = window.use && window.use('webSignUrl');
    out.signType = typeof fn;
    let webid = '';
    try { const s = JSON.parse(localStorage.getItem('SysInfo') || '{}'); if (s && s.webid) webid = String(s.webid); } catch (e) {}
    if (!webid) { try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k && k.indexOf('__tea_cache_tokens_') === 0) { const v = JSON.parse(localStorage.getItem(k) || '{}'); if (v && v.user_unique_id) { webid = String(v.user_unique_id); break; } } } } catch (e) {} }
    out.webid = webid;
    const ck = (document.cookie || '').split('; ');
    const uifid = ((ck.filter((x) => x.indexOf('UIFID=') === 0)[0] || '').slice(6));
    out.uifidLen = uifid.length;
    const p = {
      device_platform: 'webapp', aid: '6383', channel: 'channel_pc_web',
      publish_video_strategy_type: '2', pc_client_type: '1', pc_libra_divert: 'Windows',
      update_version_code: '170400', support_h265: '1', support_dash: '1',
      version_code: '170400', version_name: '17.4.0', cookie_enabled: 'true',
      screen_width: String(window.screen.width), screen_height: String(window.screen.height),
      browser_language: navigator.language || 'zh-CN', browser_platform: navigator.platform || 'Win32',
      browser_name: 'Chrome', browser_version: '131.0.0.0', browser_online: String(navigator.onLine),
      engine_name: 'Blink', engine_version: '131.0.0.0', os_name: 'Windows', os_version: '10',
      cpu_core_num: String(navigator.hardwareConcurrency || 8), device_memory: String(navigator.deviceMemory || 8),
      platform: 'PC', downlink: '10', effective_type: '4g', round_trip_time: '200'
    };
    if (webid) p.webid = webid;
    if (uifid) p.uifid = uifid;
    const qs = Object.keys(p).map((k) => encodeURIComponent(k) + '=' + encodeURIComponent(p[k])).join('&');
    const base = 'https://www.douyin.com/aweme/v1/web/aweme/listcollection/?' + qs;
    out.baseLen = base.length;
    out.res = (performance.getEntriesByType('resource') || []).map((e) => e.name).filter((u) => u.indexOf('/aweme/v1/web/') >= 0).slice(0, 6);
    let signed = base;
    if (typeof fn === 'function') {
      try { const o = await fn(base); out.signOutType = typeof o; out.signOut = JSON.stringify(o).slice(0, 300); signed = (o && o.url) || (typeof o === 'string' ? o : base); }
      catch (e) { out.signErr = String((e && e.message) || e); }
    }
    out.signed = (typeof signed === 'string') && signed.indexOf('a_bogus=') > 0;
    out.signedHead = String(signed).slice(-160);
    const candidates = [
      'https://www.douyin.com/aweme/v1/web/aweme/listcollection/',
      'https://www.douyin.com/aweme/v1/web/aweme/listcollection',
      'https://www.douyin.com/aweme/v1/web/favorite/collect/list/'
    ];
    out.tries = [];
    for (const c of candidates) {
      const suffix = String(signed).indexOf('?') > 0 ? String(signed).slice(String(signed).indexOf('?')) : '';
      const u = c + suffix;
      try {
        const r = await fetch(u, { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8', 'x-secsdk-csrf-token': 'DOWNGRADE' }, body: 'count=10&cursor=0' });
        const t = await r.text();
        const row = { ep: c, status: r.status, len: t.length, head: t.slice(0, 200) };
        try { const j = JSON.parse(t); const list = j.aweme_list || []; row.items = list.length; row.more = j.has_more; row.cursor = j.cursor; } catch (e) { row.parseErr = String((e && e.message) || e); }
        out.tries.push(row);
      } catch (e) { out.tries.push({ ep: c, err: String((e && e.message) || e) }); }
    }
  } catch (e) { out.fatal = String((e && e.message) || e); }
  return JSON.stringify(out);
})()`;
    setTimeout(async () => {
      try {
        out.raw = await wv.executeJavaScript(script, true);
      } catch (e) { out.error = String((e && e.message) || e); }
      try {
        const fsx = nodeFs;
        writeTmpJson("vns-fav-diag.json", out);
      } catch (e) { console.debug("[vns] 收藏诊断写入失败", e.message); }
      try { modal.close(); } catch (e) { /* ignore */ }
    }, 14000);
  }

  async runDouyinDiag(params) {
    const out = { at: new Date().toISOString(), codeVersion: "diag-r3", steps: [] };
    const target = (params && params.u) || "https://www.douyin.com/video/7298145681699622182";
    const modal = new Modal(this.app);
    const wv = document.createElement("webview");
    wv.setAttribute("partition", DOUYIN_PARTITION);
    wv.setAttribute("src", target);
    out.target = target;
    wv.style.width = "100%";
    wv.style.height = "100%";
    modal.onOpen = () => {
      modal.contentEl.addClass("vns-douyin-modal");
      modal.contentEl.createEl("h3", { text: "抖音诊断（结果写到 _meta/vns-douyin-diag.json）" });
      const box = modal.contentEl.createDiv({ cls: "vns-douyin-frame" });
      box.appendChild(wv);
    };
    modal.onClose = () => { try { wv.remove(); } catch (e) { /* ignore */ } modal.contentEl.empty(); };
    modal.open();

    const js = (code) => wv.executeJavaScript(code, true);
    const dump = async () => {
      try {
        out.webviewTag = typeof wv.executeJavaScript;
        out.getWebContentsType = typeof wv.getWebContents;
        out.getURL = typeof wv.getURL === "function" ? wv.getURL() : "(no getURL)";
        out.href = await js("location.href");
        out.readyState = await js("document.readyState");
        out.title = await js("document.title");
        out.text = String(await js("((document.body && document.body.innerText) || '').slice(0, 500)"));
        out.videos = await js("document.querySelectorAll('video').length");
        out.vsrc = await js("(() => { const v = document.querySelector('video'); return v ? (v.currentSrc || v.src || '') : ''; })()");
        out.hasRouterData = await js("!!window._ROUTER_DATA");
        out.routerPlay = await js(`(() => {
          try {
            const rd = window._ROUTER_DATA;
            if (!rd) return [];
            const found = (JSON.stringify(rd).match(/https?:\\/\\/[^" ]+/g) || []);
            return found.filter((u) => /(douyinvod|bytecdn|byteoversea|aweme\\.com)/i.test(u)).slice(0, 6);
          } catch (e) { return ["ERR " + e.message]; }
        })()`);
        out.resMedia = await js(`(performance.getEntriesByType('resource') || []).map((e) => e.name)
          .filter((u) => /(douyinvod|bytecdn|byteoversea|\\.mp4|\\.m4s|\\.m3u8)/i.test(u)).slice(-10)`);
        out.globals = await js(`Object.keys(window).filter((k) => /aweme|douyin|render|router|initial|pace|__P|_SSR/i.test(k)).slice(0, 40)`);
        out.htmlLen = await js("(document.documentElement.innerHTML || '').length");
        out.htmlHits = await js(`(() => {
          const h = document.documentElement.innerHTML || '';
          const m = h.match(/https?:[^"' ]*(?:douyinvod|bytecdn|byteoversea)[^"' ]*/g) || [];
          return m.slice(0, 5);
        })()`);
        out.playApi = await js(`(async () => {
          try {
            const id = (location.href.match(/video\\/(\\d+)/) || [])[1] || '';
            const r = await fetch('https://www.douyin.com/aweme/v1/web/aweme/detail/?device_platform=webapp&aid=6383&channel=channel_pc_web&aweme_id=' + id, { credentials: 'include' });
            const t = await r.text();
            const hit = (t.match(/https?:[^"\\\\ ]*(?:douyinvod|bytecdn)[^"\\\\ ]*/g) || []);
            return { status: r.status, len: t.length, head: t.slice(0, 160), media: hit.slice(0, 3) };
          } catch (e) { return { error: String((e && e.message) || e) }; }
        })()`);
        // 只记 cookie 的名字，不落值；正文只留长度
        out.docCookieNames = String(await js("document.cookie") || "").split(";").map((s) => s.split("=")[0].trim()).filter(Boolean);
        if (typeof wv.getWebContents === "function") {
          const wc = wv.getWebContents();
          out.wcOk = !!wc;
          if (wc && wc.session && wc.session.cookies) {
            const list = await wc.session.cookies.get({});
            out.cookieCount = (list || []).length;
            out.cookies = (list || []).filter((c) => String(c.domain).includes("douyin"))
              .map((c) => `${c.domain}|${c.name}`);
          }
        }
      } catch (e) {
        out.error = String((e && e.message) || e);
      }
      try {
        const fsx = nodeFs;
        fsx.writeFileSync(nodePath.join(nodeOs.tmpdir(), "vns-douyin-diag.json"),
          JSON.stringify(out, null, 2));
      } catch (e) { console.debug("[vns] 诊断写入失败", e.message); }
    };
    setTimeout(() => { dump(); }, 9000);
    setTimeout(() => { try { modal.close(); } catch (e) { /* ignore */ } }, 40000);
  }

  /** 抓某个抖音页面自己发的接口（用于发现收藏夹/喜欢/作品端点） */
  async runProbe(url) {
    const out = { at: new Date().toISOString(), codeVersion: "probe-r1", target: url };
    const modal = new Modal(this.app);
    const wv = document.createElement("webview");
    wv.setAttribute("partition", DOUYIN_PARTITION);
    wv.setAttribute("src", url);
    wv.style.width = "100%";
    wv.style.height = "100%";
    modal.onOpen = () => {
      modal.contentEl.addClass("vns-douyin-modal");
      modal.contentEl.createEl("h3", { text: "接口探测" });
      const box = modal.contentEl.createDiv({ cls: "vns-douyin-frame" });
      box.appendChild(wv);
    };
    modal.onClose = () => { try { wv.remove(); } catch (e) { /* ignore */ } modal.contentEl.empty(); };
    modal.open();
    setTimeout(async () => {
      try {
        const js = `(() => {
          const res = (performance.getEntriesByType('resource') || []).map((e) => e.name)
            .filter((u) => u.indexOf('/aweme/v1/web/') >= 0)
            .map((u) => u.split('&a_bogus')[0].split('&msToken')[0]);
          const uniq = [];
          for (const u of res) { const k = u.split('?')[0]; if (!uniq.some((x) => x.split('?')[0] === k)) uniq.push(u); }
          return JSON.stringify({
            href: location.href,
            title: document.title,
            uniq: uniq.slice(0, 12),
            body: ((document.body && document.body.innerText) || '').slice(0, 300)
          });
        })()`;
        out.raw = await wv.executeJavaScript(js, true);
      } catch (e) { out.error = String((e && e.message) || e); }
      try {
        writeTmpJson("vns-probe.json", out);
      } catch (e) { /* ignore */ }
      try { modal.close(); } catch (e) { /* ignore */ }
    }, 14000);
  }


  /** 笔记正文里的播放器：现取直链 + 原生 <video> 播放（干净的播放界面，不会过期） */
  async renderNotePlayer(src, el) {
    const wrap = el.createDiv({ cls: "vns-note-player" });
    const stage = wrap.createDiv({ cls: "vns-note-stage" });
    // 不用原生 controls：Chromium 内置控件条只在「播放中且鼠标离开视频」时才会自己淡出，
    // 暂停就永远挂在画面上，也没法用 CSS 关掉。这里整套自绘，显隐才可控。
    const video = stage.createEl("video", { attr: { playsinline: "playsinline", preload: "metadata" } });
    const ctl = stage.createDiv({ cls: "vns-note-ctl" });
    const prog = ctl.createDiv({ cls: "vns-note-prog" });
    const progFill = prog.createDiv({ cls: "vns-note-prog-fill" });
    const row = ctl.createDiv({ cls: "vns-note-row" });
    const playBtn = row.createEl("button", { cls: "vns-note-btn", attr: { "aria-label": "播放 / 暂停" } });
    setCtlIcon(playBtn, "play");
    const timeEl = row.createSpan({ cls: "vns-note-time", text: "0:00 / 0:00" });
    row.createDiv({ cls: "vns-note-spacer" });
    const muteBtn = row.createEl("button", { cls: "vns-note-btn", attr: { "aria-label": "静音" } });
    setCtlIcon(muteBtn, "volume-2");
    const vol = row.createEl("input", { cls: "vns-note-vol", attr: { type: "range", min: "0", max: "100", value: "100", "aria-label": "音量" } });
    const fsBtn = row.createEl("button", { cls: "vns-note-btn", attr: { "aria-label": "全屏" } });
    setCtlIcon(fsBtn, "maximize");
    const bar = wrap.createDiv({ cls: "vns-note-bar" });
    const hint = bar.createSpan({ cls: "vns-note-hint", text: "" });
    const refresh = bar.createEl("button", { text: "刷新链接" });
    const openBtn = bar.createEl("button", { text: "打开抖音页" });
    if (/douyin\.com|iesdouyin\.com/.test(src)) {
      openBtn.onclick = () => this.playVideoUrl(src);
    } else {
      openBtn.remove();
    }

    // 命中直链缓存：立刻出画面（封面 + 直链），解析放到空闲时再说
    const idm = (/douyin\.com|iesdouyin\.com/.test(src)
      ? ((src.match(/(?:video|note)\/(\d{6,})/) || src.match(/(\d{6,})/) || [])[1] || "")
      : "");
    let hot = null;
    try { hot = idm ? this.playCached(idm) : null; } catch (e) { hot = null; }
    if (hot) {
      if (hot.cover) video.setAttribute("poster", hot.cover);
      video.src = hot.urls[0];
      hint.setText("已载入（缓存直链，秒开）");
    }

    let lastUrls = [];
    let tried = 0;
    const load = async (silent) => {
      hint.setText(silent ? "正在刷新播放地址…" : "正在获取播放地址…");
      let r = {};
      if (/douyin\.com|iesdouyin\.com/.test(src)) {
        const m = src.match(/(?:video|note)\/(\d{6,})/);
        const id = m ? m[1] : (src.match(/(\d{6,})/) || [])[1];
        if (!id) { hint.setText("链接里没有作品 id"); return; }
        r = await this.resolveDouyinPlay(id);
        if (r && r.cover) video.setAttribute("poster", r.cover);
      } else {
        r = { urls: [src] };
      }
      if (!r || r.err || !(r.urls || []).length) {
        hint.setText(`取不到播放地址${r && r.err ? `：${r.err}` : ""}（点「刷新链接」重试）`);
        return;
      }
      lastUrls = r.urls || [];
      video.src = lastUrls[0];
      tried = 0;
      hint.setText("已载入，可播放/暂停/拖动；链接失效时点「刷新链接」");
      try { await video.play().catch(() => {}); } catch (e) { /* ignore */ }
    };

    video.addEventListener("error", () => {
      if (tried < 2 && lastUrls.length > tried + 1) {
        tried += 1;
        video.src = lastUrls[tried];
        return;
      }
      if (tried < 2) { tried += 1; load(true); return; }
      hint.setText("播放失败：直链可能已过期，点「刷新链接」重新取");
    });
    refresh.onclick = () => { tried = 0; load(true); };

    // ---- 自绘控制条：播放/暂停、进度、时间、音量、全屏 ----
    const paint = () => {
      const dur = isFinite(video.duration) ? video.duration : 0;
      const cur = video.currentTime || 0;
      progFill.style.width = dur ? `${Math.min(100, (cur / dur) * 100)}%` : "0%";
      timeEl.setText(`${fmtTime(cur)} / ${dur ? fmtTime(dur) : "0:00"}`);
    };
    const togglePlay = () => {
      if (video.paused) video.play().catch(() => {});
      else video.pause();
    };
    playBtn.onclick = (ev) => { ev.preventDefault(); togglePlay(); };
    muteBtn.onclick = (ev) => {
      ev.preventDefault();
      video.muted = !video.muted;
      setCtlIcon(muteBtn, video.muted ? "volume-x" : "volume-2");
    };
    vol.oninput = () => {
      const v = Number(vol.value) / 100;
      video.volume = v;
      video.muted = v === 0;
      setCtlIcon(muteBtn, video.muted ? "volume-x" : "volume-2");
    };
    fsBtn.onclick = (ev) => {
      ev.preventDefault();
      try {
        if (document.fullscreenElement) document.exitFullscreen();
        else stage.requestFullscreen();
      } catch (e) { /* ignore */ }
    };
    video.addEventListener("click", togglePlay);
    video.addEventListener("dblclick", (ev) => { ev.preventDefault(); fsBtn.onclick(ev); });
    video.addEventListener("play", () => setCtlIcon(playBtn, "pause"));
    video.addEventListener("pause", () => setCtlIcon(playBtn, "play"));
    video.addEventListener("timeupdate", paint);
    video.addEventListener("durationchange", paint);
    video.addEventListener("progress", paint);
    video.addEventListener("loadedmetadata", paint);
    let dragging = false;
    const seekAt = (ev) => {
      const r = prog.getBoundingClientRect();
      const ratio = Math.min(1, Math.max(0, (ev.clientX - r.left) / r.width));
      if (isFinite(video.duration)) video.currentTime = ratio * video.duration;
      paint();
    };
    prog.addEventListener("mousedown", (ev) => { dragging = true; seekAt(ev); ev.preventDefault(); });
    window.addEventListener("mousemove", (ev) => { if (dragging) seekAt(ev); });
    window.addEventListener("mouseup", () => { dragging = false; });

    // ---- 自动隐藏：光标静止 1.5s 或移出播放区就收起；停在控制条上不收 ----
    let idleTimer = null;
    let overCtl = false;
    const hideCtl = () => { clearTimeout(idleTimer); stage.addClass("is-ctl-idle"); };
    const wakeCtl = () => {
      stage.removeClass("is-ctl-idle");
      clearTimeout(idleTimer);
      idleTimer = setTimeout(() => { if (!overCtl && !dragging) hideCtl(); }, 1500);
    };
    // 用文档级 mousemove + 命中测试唤醒：视频被点后会拿焦点、DOM 里还可能有遮盖层，
    // 只绑在 stage 上容易收不到事件（1.1.31 就出现过「永远不显示」）。
    const doc = stage.ownerDocument || document;
    const inStage = (ev) => {
      const r = stage.getBoundingClientRect();
      if (!r.width || !r.height) return true;
      return ev.clientX >= r.left && ev.clientX <= r.right && ev.clientY >= r.top && ev.clientY <= r.bottom;
    };
    const onDocMove = (ev) => {
      if (!stage.isConnected) { doc.removeEventListener("mousemove", onDocMove, true); return; }
      if (!inStage(ev)) {
        if (!stage.classList.contains("is-ctl-idle")) hideCtl();
        return;
      }
      if (ctl.contains(ev.target)) return; // 在控制条上不动它，交给 overCtl
      wakeCtl();
    };
    doc.addEventListener("mousemove", onDocMove, true);
    stage.addEventListener("mousedown", wakeCtl);
    ctl.addEventListener("mouseenter", () => { overCtl = true; stage.removeClass("is-ctl-idle"); clearTimeout(idleTimer); });
    ctl.addEventListener("mouseleave", () => { overCtl = false; wakeCtl(); });
    video.addEventListener("play", wakeCtl);
    video.addEventListener("pause", wakeCtl);
    wakeCtl(); // 打开笔记时先显示，静止 1.5s 后自己收
    paint();

    if (hot) {
      // 已经有画面：缓存超过软期限时后台刷新，用户无感
      if (Date.now() - Number(hot.at || 0) > PLAY_CACHE_SOFT) setTimeout(() => { load(true).catch(() => {}); }, 1200);
    } else {
      setTimeout(() => { load(false).catch(() => {}); }, 30);
    }
  }

  /** 给历史笔记补上正文播放器（只处理有 douyin_id 的笔记，幂等） */
  async upgradeDouyinNotes() {
    const files = this.app.vault.getMarkdownFiles();
    let changed = 0;
    let skipped = 0;
    for (const f of files) {
      const cache = this.app.metadataCache.getFileCache(f);
      const fm = cache && cache.frontmatter;
      const id = fm && (fm.douyin_id || fm.douyinId);
      if (!id) continue;
      let data = await this.app.vault.read(f);
      if (data.indexOf("```vns-player") >= 0) { skipped += 1; continue; }
      const url = `https://www.douyin.com/video/${String(id).replace(/^"|"$/g, "")}`;
      const lines = data.split("\n");
      let at = lines.findIndex((l) => l.startsWith("# "));
      if (at < 0) {
        at = lines.findIndex((l) => l.trim() === "---" && lines.indexOf(l) !== 0);
        at = 0;
      }
      lines.splice(at + 1, 0, "", "```vns-player", url, "```");
      await this.app.vault.modify(f, lines.join("\n"));
      changed += 1;
    }
    new Notice(`已为 ${changed} 篇抖音笔记补上播放器${skipped ? `（${skipped} 篇已有）` : ""}`);
    return { changed, skipped };
  }

  /** 常驻隐藏 webview：给笔记里的播放器现取抖音直链（放在屏幕外，但要给真实视口） */
  async ensureHiddenWv() {
    if (!this._hwv) {
      const box = document.createElement("div");
      box.className = "vns-hidden-wv";
      document.body.appendChild(box);
      const wv = document.createElement("webview");
      wv.setAttribute("partition", DOUYIN_PARTITION);
      wv.setAttribute("src", "https://www.douyin.com/user/self?showTab=favorite_collection");
      wv.setAttribute("webpreferences", "backgroundThrottling=false");
      wv.style.width = "100%";
      wv.style.height = "100%";
      box.appendChild(wv);
      this._hwv = wv;
      this._hwvBox = box;
    }
    if (this._hwvOk) return this._hwv;
    this._hwvOk = await this.waitFavSigner(this._hwv, 60000);
    return this._hwv;
  }

  /** 现取某个抖音作品的播放直链（新鲜，带签名），失败返回 {err} */
  /** 直链缓存文件（内存 + 磁盘）：同一作品 20 分钟内复用，打开笔记秒出画面 */
  playCachePath() { return ".vns/douyin-play-cache.json"; }

  async loadPlayCache() {
    if (this._playCache) return this._playCache;
    this._playCache = new Map();
    try {
      const a = this.app.vault.adapter;
      if (await a.exists(this.playCachePath())) {
        const j = JSON.parse((await a.read(this.playCachePath())) || "{}");
        for (const k of Object.keys(j || {})) {
          const v = j[k];
          if (v && v.at && Array.isArray(v.urls) && v.urls.length) this._playCache.set(String(k), v);
        }
      }
    } catch (e) { /* 缓存坏了就当没有 */ }
    return this._playCache;
  }

  playCached(id, maxAgeMs) {
    const c = this._playCache && this._playCache.get(String(id));
    if (!c || !Array.isArray(c.urls) || !c.urls.length) return null;
    if (Date.now() - Number(c.at || 0) > (maxAgeMs || PLAY_CACHE_TTL)) return null;
    return c;
  }

  async putPlayCache(id, data) {
    if (!data || !Array.isArray(data.urls) || !data.urls.length) return;
    try {
      await this.loadPlayCache();
      this._playCache.set(String(id), {
        at: Date.now(), urls: data.urls.slice(0, 8), cover: data.cover || "",
        dur: data.dur || 0, desc: data.desc || "", author: data.author || "",
      });
      const obj = {};
      for (const [k, v] of this._playCache) obj[k] = v;
      const a = this.app.vault.adapter;
      if (!(await a.exists(".vns"))) await a.mkdir(".vns");
      await a.write(this.playCachePath(), JSON.stringify(obj));
    } catch (e) { console.debug("[vns] 直链缓存写入失败", e && e.message); }
  }

  /**
   * 解析抖音直链（带缓存 + 并发去重）。
   * 命中缓存直接返回：打开笔记时播放器立刻有画面；缓存偏旧时先给旧的，后台悄悄刷新。
   */
  async resolveDouyinPlay(id, opts) {
    opts = opts || {};
    const key = String(id || "");
    if (!key) return { err: "no-id" };
    await this.loadPlayCache();
    const cached = this.playCached(key, opts.maxAge);
    if (cached && !opts.force) {
      if (Date.now() - Number(cached.at || 0) > PLAY_CACHE_SOFT
        && !(this._playInflight && this._playInflight.has(key))) {
        this.resolveDouyinPlay(key, { force: true }).catch(() => {});
      }
      return cached;
    }
    this._playInflight = this._playInflight || new Map();
    if (this._playInflight.has(key)) return this._playInflight.get(key);
    const task = this._resolveDouyinPlayRemote(key)
      .then((r) => { if (r && !r.err) this.putPlayCache(key, r).catch(() => {}); return r; })
      .finally(() => { try { this._playInflight.delete(key); } catch (e) { /* ignore */ } });
    this._playInflight.set(key, task);
    return task;
  }

  /** 真正去抖音页面里取一次直链（不走缓存） */
  async _resolveDouyinPlayRemote(id) {
    const wv = await this.ensureHiddenWv();
    if (!this._hwvOk) return { err: "没连上抖音（请先在设置里扫码登录）" };
    const js = `(async () => {
      const P = 'device_platform=webapp&aid=6383&channel=channel_pc_web&pc_client_type=1&pc_libra_divert=Windows&update_version_code=170400&version_code=170400&version_name=17.4.0&cookie_enabled=true&platform=PC';
      try {
        const r = await fetch('https://www.douyin.com/aweme/v1/web/aweme/detail/?' + P + '&aweme_id=' + ${JSON.stringify(String(id))}, { credentials: 'include' });
        const t = await r.text();
        const j = JSON.parse(t);
        const d = j && j.aweme_detail;
        if (!d) return JSON.stringify({ err: (j && (j.status_msg || j.filter_detail || 'no-detail')) || 'no-detail', status: r.status });
        const v = d.video || {};
        const urls = [];
        const seen = {};
        const addUrl = (u) => {
          if (typeof u !== "string" || u.indexOf("http") !== 0) return;
          if (u.indexOf("douyin-pc-web/") >= 0 || u.indexOf("/uuu_") >= 0) return; // CDN 占位片，没有音轨
          if (seen[u]) return;
          seen[u] = 1;
          urls.push(u);
        };
        for (const u of (((v.play_addr_h264 || {}).url_list) || [])) addUrl(u);
        for (const u of (((v.play_addr || {}).url_list) || [])) addUrl(u);
        for (const u of (((v.download_addr || {}).url_list) || [])) addUrl(u);
        for (const br of (v.bit_rate || []).slice().sort((a, b) => Number(b.bit_rate || 0) - Number(a.bit_rate || 0))) {
          for (const u of (((br.play_addr || {}).url_list) || [])) addUrl(u);
        }
        const cover = (((v.cover || {}).url_list) || [])[0] || ((((v.dynamic_cover || {}).url_list) || [])[0]) || '';
        const dur = Number(v.duration || 0);
        const desc = String(d.desc || '');
        const author = String(((d.author || {}).nickname) || '');
        return JSON.stringify({ urls: urls.slice(0, 8), cover: cover, dur: dur > 1000 ? Math.round(dur / 1000) : dur, desc: desc, author: author });
      } catch (e) { return JSON.stringify({ err: String(e.message || e) }); }
    })()`;
    try {
      const raw = await wv.executeJavaScript(js, true);
      return JSON.parse(raw || "{}");
    } catch (e) {
      return { err: String(e.message || e) };
    }
  }

  /** 自检：量一次「冷解析」和一次「缓存命中」，证明打开笔记不再等网络 */
  /** 控制条自动隐藏自检：mousemove 后 ~1.5s 收起、mouseleave 立刻收起、悬停控制条保持展开 */
  async runCtlAutoProbe(url) {
    const out = { codeVersion: "ctlauto-r2", at: new Date().toISOString(), url: url || "" };
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const seen = [];
    try {
      let view = null;
      for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE_PLAYER)) {
        if (leaf.view && leaf.view.videoEl) { view = leaf.view; break; }
      }
      if (!view && url) {
        await this.playVideoUrl(url);
        await sleep(2500);
        for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE_PLAYER)) {
          if (leaf.view && leaf.view.videoEl) { view = leaf.view; break; }
        }
      }
      out.playerFound = !!view;
      if (!view) { out.error = "没有打开的原生播放器（可用 obsidian://vns?cmd=ctlauto&u=<url> 指定视频）"; }
      else {
        const wraps = Array.from(view.containerEl.querySelectorAll(".vns-player"));
        const bars = Array.from(view.containerEl.querySelectorAll(".vns-ctl"));
        out.wrapCount = wraps.length;
        out.barCount = bars.length;
        const wrap = wraps[wraps.length - 1];
        const bar = bars[bars.length - 1];
        out.liveWrap = !!(wrap && wrap.isConnected);
        out.liveBar = !!(bar && bar.isConnected);
        const idle = () => !!(wrap && wrap.classList.contains("vns-ui-idle"));
        out.idleAtStart = idle();
        try { view.videoEl.pause(); } catch (e) { /* ignore */ }

        // 自己挂一组探针监听，确认合成事件真的到达元素（排除「监听没挂在这份 DOM 上」）
        wrap.addEventListener("mousemove", () => seen.push("move:" + Date.now() % 100000));
        wrap.addEventListener("mouseleave", () => seen.push("leave:" + Date.now() % 100000));
        bar.addEventListener("mouseenter", () => seen.push("enter:" + Date.now() % 100000));

        // ① 移动鼠标 → 展开，并在 2.6s 内每 250ms 采一次状态（看 1.5s 计时器有没有触发）
        wrap.dispatchEvent(new MouseEvent("mousemove", { bubbles: true }));
        const samples = [];
        for (let i = 0; i < 11; i++) { await sleep(250); samples.push(idle() ? 1 : 0); }
        out.idleTimeline = samples.join("");          // 期望前面若干 0，1.5s 后变 1
        out.afterMove = samples[0] === 1;             // 期望 false

        // ② 鼠标移出 → 立刻收起
        wrap.dispatchEvent(new MouseEvent("mousemove", { bubbles: true }));
        await sleep(60);
        const beforeLeave = idle();
        wrap.dispatchEvent(new MouseEvent("mouseleave", { bubbles: false }));
        await sleep(120);
        out.beforeLeave = beforeLeave;                // 期望 false
        out.afterLeave = idle();                      // 期望 true

        // ③ 指针停在控制条上 → 保持展开
        bar.dispatchEvent(new MouseEvent("mouseenter", { bubbles: false }));
        await sleep(1700);
        out.barHoverIdle = idle();                    // 期望 false
        bar.dispatchEvent(new MouseEvent("mouseleave", { bubbles: false }));
        await sleep(1700);
        out.afterBarLeaveIdle = idle();               // 期望 true

        out.cssOpacity = (() => { try { return getComputedStyle(bar).opacity; } catch (e) { return ""; } })();
        out.seen = seen;
        out.pass = out.afterMove === false && /^0+1+$/.test(out.idleTimeline || "")
          && out.afterLeave === true && out.barHoverIdle === false && out.afterBarLeaveIdle === true;
      }
    } catch (e) {
      out.error = String((e && e.message) || e);
    }
    try { nodeFs.writeFileSync(nodePath.join(nodeOs.tmpdir(), "vns-ctlauto.json"), JSON.stringify(out, null, 2)); } catch (e) { /* ignore */ }
    return out;
  }

  /** 正文播放器自检：确认原生控件已去掉、自绘控制条能自动隐藏 */
  /** 找到当前活动笔记里已渲染的正文播放器 stage */
  findNoteStage() {
    const leaves = this.app.workspace.getLeavesOfType("markdown");
    for (const lf of leaves) {
      const el = lf.view && lf.view.containerEl;
      if (!el || !el.querySelector) continue;
      const st = el.querySelector(".vns-note-player .vns-note-stage");
      if (st) return st;
    }
    return document.querySelector(".vns-note-player .vns-note-stage");
  }

  /**
   * 真光标联调：记录 stage 上的真实事件（含 isTrusted）与 is-ctl-idle 类变化。
   * 用来验证「移入显示 / 静止 1.5s 隐藏 / 移出隐藏」在真实鼠标下是否成立。
   */
  async runCtlStat(target) {
    const out = { at: Date.now(), target, codeVersion: "ctlstat-r1" };
    try {
      const wins = Array.from(document.querySelectorAll(".vns-player"));
      const notes = Array.from(document.querySelectorAll(".vns-note-player"));
      out.playerCount = wins.length;
      out.noteCount = notes.length;
      out.ctlCount = document.querySelectorAll(".vns-ctl").length;
      out.noteCtlCount = document.querySelectorAll(".vns-note-ctl").length;
      const st = target === "note" ? document.querySelector(".vns-note-ctl") : document.querySelector(".vns-player");
      const bar = target === "note" ? document.querySelector(".vns-note-ctl") : document.querySelector(".vns-ctl");
      out.hasStage = !!st;
      out.hasBar = !!bar;
      if (bar) {
        const cs = getComputedStyle(bar);
        const r = bar.getBoundingClientRect();
        out.bar = { opacity: cs.opacity, pe: cs.pointerEvents, cls: String(bar.className || "").slice(0, 80), rect: { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) }, visible: !!(r.width && r.height) };
      }
      if (st) out.stageCls = String(st.className || "").slice(0, 120);
      const v = document.querySelector(".vns-player video") || document.querySelector(".vns-note-player video");
      if (v) out.video = { paused: v.paused, t: Math.round(v.currentTime), hasControls: v.hasAttribute("controls") };
      out.active = String((document.activeElement && document.activeElement.tagName) || "");
    } catch (e) { out.error = String(e && e.message || e); }
    writeTmpJson("vns-ctlstat.json", out);
    return out;
  }

  async runCtlWatch(op, target) {
    const out = { op, codeVersion: "ctlwatch-r1", at: Date.now() };
    try {
      if (op === "stop") {
        if (this._ctlWatch) { this._ctlWatch.off(); this._ctlWatch = null; }
        out.stopped = true;
      } else if (op === "start") {
        const usePlayer = target === "player";
        const st = usePlayer ? document.querySelector(".vns-player") : this.findNoteStage();
        if (!st) {
          out.error = "no-stage";
        } else {
          if (this._ctlWatch) this._ctlWatch.off();
          const t0 = Date.now();
          const log = [];
          const rec = (ev) => log.push({
            t: Date.now() - t0, type: ev.type, trust: ev.isTrusted,
            cx: ev.clientX, cy: ev.clientY, sx: ev.screenX, sy: ev.screenY,
            idle: st.classList.contains(usePlayer ? "vns-ui-idle" : "is-ctl-idle"),
          });
          const types = ["mousemove", "mouseenter", "mouseleave", "mouseover", "mouseout"];
          for (const t of types) st.addEventListener(t, rec, true);
          const mo = new MutationObserver(() => {
            const ctlEl = usePlayer ? st.querySelector(".vns-ctl") : st.querySelector(".vns-note-ctl");
            const cst = ctlEl ? getComputedStyle(ctlEl) : null;
            log.push({
              t: Date.now() - t0, type: "class",
              idle: st.classList.contains(usePlayer ? "vns-ui-idle" : "is-ctl-idle"),
              opacity: cst ? cst.opacity : null,
              pe: cst ? cst.pointerEvents : null,
              cls: String(st.className || "").replace(/\s+/g, " ").trim().slice(0, 120),
            });
          });
          mo.observe(st, { attributes: true, attributeFilter: ["class"] });
          const rect = st.getBoundingClientRect();
          let lastOp = null;
          const iv = setInterval(() => {
            const ctlEl = usePlayer ? st.querySelector(".vns-ctl") : st.querySelector(".vns-note-ctl");
            if (!ctlEl) return;
            const cs2 = getComputedStyle(ctlEl);
            const sig = cs2.opacity + "|" + cs2.pointerEvents + "|" + (st.classList.contains(usePlayer ? "vns-ui-idle" : "is-ctl-idle") ? "idle" : "shown");
            if (sig === lastOp) return;
            lastOp = sig;
            log.push({ t: Date.now() - t0, type: "css", opacity: cs2.opacity, pe: cs2.pointerEvents, idle: st.classList.contains(usePlayer ? "vns-ui-idle" : "is-ctl-idle") });
          }, 120);
          this._ctlWatch = {
            stage: st, log, t0, mo,
            rect: { x: rect.x, y: rect.y, w: rect.width, h: rect.height },
            off: () => {
              for (const t of types) st.removeEventListener(t, rec, true);
              try { clearInterval(iv); } catch (e) {}
              try { mo.disconnect(); } catch (e) {}
            },
          };
          out.started = true;
          out.rect = this._ctlWatch.rect;
          out.metrics = {
            screenX: window.screenX, screenY: window.screenY,
            innerW: window.innerWidth, innerH: window.innerHeight,
            outerW: window.outerWidth, outerH: window.outerHeight,
            screenW: window.screen.width, screenH: window.screen.height,
            dpr: window.devicePixelRatio,
          };
          out.idle = st.classList.contains(usePlayer ? "vns-ui-idle" : "is-ctl-idle");
        }
      } else {
        const w = this._ctlWatch;
        if (!w) out.error = "not-started";
        else {
          out.rect = w.rect;
          out.log = w.log.slice(-260);
          out.count = w.log.length;
          out.idleNow = w.stage.classList.contains("is-ctl-idle");
          const ctl = w.stage.querySelector(".vns-note-ctl");
          const cs = ctl ? getComputedStyle(ctl) : null;
          const vid = w.stage.querySelector("video");
          out.render = {
            ctlOpacity: cs ? cs.opacity : null,
            ctlTransform: cs ? cs.transform : null,
            ctlPointerEvents: cs ? cs.pointerEvents : null,
            ctlRect: ctl ? (() => { const r = ctl.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) }; })() : null,
            videoPaused: vid ? vid.paused : null,
            videoTime: vid ? Math.round(vid.currentTime * 10) / 10 : null,
          };
          out.trustedEvents = w.log.filter((e) => e.type !== "class" && e.trust === true).length;
          out.syntheticEvents = w.log.filter((e) => e.type !== "class" && e.trust === false).length;
          out.idleTimeline = w.log.map((e) => (e.type === "class" ? (e.idle ? "1" : "0") : ".")).join("").slice(-140);
        }
      }
    } catch (e) {
      out.error = String((e && e.message) || e);
    }
    try {
      const fs = require("fs");
      const os = require("os");
      const path = require("path");
      fs.writeFileSync(path.join(os.tmpdir(), "vns-ctlwatch.json"), JSON.stringify(out, null, 2));
    } catch (e) {}
    return out;
  }

  async runNoteCtlProbe() {
    const out = { codeVersion: "notectl-r1", at: new Date().toISOString() };
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    try {
      // 库里可能已经被清空，所以临时造一篇带 ```vns-player 的笔记来测，测完删掉
      const tmpPath = "_meta/vns-notectl-test.md";
      let file = this.app.vault.getAbstractFileByPath(tmpPath);
      if (!file) {
        const folder = this.app.vault.getAbstractFileByPath("_meta");
        if (!folder) { try { await this.app.vault.createFolder("_meta"); } catch (e) { /* 已存在 */ } }
        file = await this.app.vault.create(tmpPath,
          "# 控制条自检\n\n```vns-player\nhttps://www.douyin.com/video/7714723097256971563\n```\n");
      }
      out.file = file.path;
      {
        await this.app.workspace.getLeaf(false).openFile(file);
        await sleep(3000);
        const players = Array.from(document.querySelectorAll(".vns-note-player"));
        out.playerCount = players.length;
        const pv = players[players.length - 1];
        out.live = !!(pv && pv.isConnected);
        if (!pv) out.error = "正文播放器没渲染出来";
        else {
          const stage = pv.querySelector(".vns-note-stage");
          const ctl = pv.querySelector(".vns-note-ctl");
          const video = pv.querySelector("video");
          out.hasStage = !!stage; out.hasCtl = !!ctl; out.hasVideo = !!video;
          out.nativeControls = !!(video && video.hasAttribute("controls"));   // 期望 false
          out.progBar = !!(pv.querySelector(".vns-note-prog-fill"));
          out.buttons = Array.from(pv.querySelectorAll(".vns-note-btn")).length; // 期望 3
          const idle = () => !!(stage && stage.classList.contains("is-ctl-idle"));
          out.idleAtStart = idle();

          stage.dispatchEvent(new MouseEvent("mousemove", { bubbles: true }));
          const samples = [];
          for (let i = 0; i < 11; i++) { await sleep(250); samples.push(idle() ? 1 : 0); }
          out.idleTimeline = samples.join("");
          out.afterMove = samples[0] === 1;   // 期望 false

          stage.dispatchEvent(new MouseEvent("mousemove", { bubbles: true }));
          await sleep(60);
          out.beforeLeave = idle();           // 期望 false
          stage.dispatchEvent(new MouseEvent("mouseleave", { bubbles: false }));
          await sleep(120);
          out.afterLeave = idle();            // 期望 true

          ctl.dispatchEvent(new MouseEvent("mouseenter", { bubbles: false }));
          await sleep(1700);
          out.ctlHoverIdle = idle();           // 期望 false

          out.cssOpacity = (() => { try { return getComputedStyle(ctl).opacity; } catch (e) { return ""; } })();
          out.pass = out.nativeControls === false && out.progBar && out.buttons === 3
            && out.afterMove === false && /^0+1+$/.test(out.idleTimeline || "")
            && out.afterLeave === true && out.ctlHoverIdle === false;
        }
      }
      try {
        const tf = this.app.vault.getAbstractFileByPath("_meta/vns-notectl-test.md");
        if (tf) await this.app.vault.delete(tf, true);
      } catch (e) { /* ignore */ }
    } catch (e) {
      out.error = String((e && e.message) || e);
    }
    try { nodeFs.writeFileSync(nodePath.join(nodeOs.tmpdir(), "vns-notectl.json"), JSON.stringify(out, null, 2)); } catch (e) { /* ignore */ }
    return out;
  }

  async runPlayPerfProbe(id) {
    const out = { id: String(id || ""), at: new Date().toISOString(), codeVersion: "perf-r1" };
    const t0 = Date.now();
    await this.ensureHiddenWv();
    out.prewarmMs = Date.now() - t0;
    out.signer = !!this._hwvOk;
    if (!out.id) { out.err = "no-id"; nodeFs.writeFileSync(nodePath.join(nodeOs.tmpdir(), "vns-perf.json"), JSON.stringify(out, null, 2)); return out; }
    try {
      const t1 = Date.now();
      const a = await this.resolveDouyinPlay(out.id, { force: true });
      out.coldMs = Date.now() - t1;
      out.coldUrls = ((a && a.urls) || []).length;
      const t2 = Date.now();
      const b = await this.resolveDouyinPlay(out.id);
      out.warmMs = Date.now() - t2;
      out.warmUrls = ((b && b.urls) || []).length;
      out.cached = !!this.playCached(String(out.id));
      out.cachedCover = !!(this.playCached(String(out.id)) || {}).cover;
    } catch (e) {
      out.err = String((e && e.message) || e);
    }
    nodeFs.writeFileSync(nodePath.join(nodeOs.tmpdir(), "vns-perf.json"), JSON.stringify(out, null, 2));
    console.debug("[vns] perf", JSON.stringify(out));
    return out;
  }

  /** 收藏夹 tab 的页面地址 */
  douyinFolderUrl() {
    return "https://www.douyin.com/user/self?showTab=favorite_collection&showSubTab=favorite_folder";
  }

  /** ===== 收藏夹：读收藏夹列表（tab 点击 + React props 深度扫描）===== */
  /**
   * 抖音的「收藏夹」不是独立 URL，showSubTab 参数经常失效，必须点 tab。
   * 因此这里做三件事：
   *  1. 自己找「收藏夹」tab 并点一下；
   *  2. 用通用深度扫描在 React props 里找任意层级带 collectionFolderId 的对象
   *     （原来只扫 ul[data-e2e=scroll-list] > li 的祖先链，DOM 一改版就全空）；
   *  3. 读不到时把诊断信息（tab 文本、资源请求、DOM 采样）写到 .vns/fav-folder-diag.json。
   */
  async loadDouyinFolders(wv) {
    // 优先直连接口：/aweme/v1/web/collects/list/ 直接给收藏夹，不依赖页面 DOM/React 渲染
    try {
      const api = await this.apiDouyinFolders(wv);
      if (api && api.ok && api.folders.length) {
        this._favFolderDiag = { via: "api", count: api.folders.length, folders: api.folders.slice(0, 20) };
        this.writeFavFolderProbe({
          tag: "load-douyin-folders-api-ok", at: new Date().toISOString(),
          count: api.folders.length, folders: api.folders.slice(0, 20),
        }).catch(() => {});
        return api.folders;
      }
      this._favFolderDiag = { via: "api-failed", err: (api && api.err) || "", blocked: !!(api && api.blocked) };
    } catch (e) { console.debug("[vns] 接口读收藏夹失败，回退点页面", e.message); }
    // 兜底：老办法，点页面 + 扫 React fiber
    const js = `(async () => {
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      const diag = { href: location.href, tabs: [], tabClicked: 0, li: 0, fiber: 0, globals: [], res: [], sample: '', note: '' };
      try {

      for (let i = 0; i < 20; i += 1) {
        if (document.body && document.body.querySelector('a, span, div')) break;
        await wait(500);
      }
      await wait(800);

      const map = new Map();
      const put = (obj) => {
        const id = obj.collectionFolderId || obj.collectFolderId;
        if (!id) return false;
        const key = String(id);
        if (!/^[0-9]{4,}$/.test(key)) return false;
        const name = obj.collectionFolderName || obj.collectFolderName || obj.folderName || obj.collectName || obj.name || '';
        const total = Number(obj.videoTotal || obj.awemeCount || obj.itemTotal || obj.total || 0) || 0;
        const prev = map.get(key);
        const clean = String(name).replace(/\\s+/g, ' ').trim();
        if (!prev || (!prev.name && clean)) {
          map.set(key, { id: key, name: clean || (prev && prev.name) || '', total: total || (prev && prev.total) || 0 });
        }
        return true;
      };
      const SKIP = { return: 1, child: 1, sibling: 1, stateNode: 1, alternate: 1, memoizedState: 1, updateQueue: 1, _owner: 1, ref: 1 };
      const walk = (val, depth) => {
        if (!val || typeof val !== 'object' || depth > 5) return;
        if (Array.isArray(val)) {
          for (let i = 0; i < val.length && i < 200; i += 1) walk(val[i], depth + 1);
          return;
        }
        let hit = false;
        try { hit = put(val); } catch (e) {}
        if (hit) return;
        let keys = [];
        try { keys = Object.keys(val); } catch (e) { return; }
        for (const k of keys) {
          if (SKIP[k]) continue;
          let v2 = null;
          try { v2 = val[k]; } catch (e) { continue; }
          if (v2 && typeof v2 === 'object') walk(v2, depth + 1);
        }
      };
      const scanDom = () => {
        let li = 0;
        const els = document.querySelectorAll('*');
        for (let i = 0; i < els.length; i += 1) {
          const el = els[i];
          if (el.tagName === 'LI') li += 1;
          let pk = null;
          try { pk = Object.keys(el).find((x) => x.indexOf('__reactProps$') === 0); } catch (e) {}
          if (pk) { try { walk(el[pk], 0); } catch (e) {} }
          if (map.size) continue;
          let fk = null;
          try { fk = Object.keys(el).find((x) => x.indexOf('__reactFiber$') === 0); } catch (e) {}
          if (!fk) continue;
          let node = el[fk];
          for (let d = 0; d < 8 && node; d += 1) {
            try { walk(node.memoizedProps, 0); } catch (e) {}
            node = node.return;
          }
        }
        diag.li = li;
        diag.fiber = map.size;
      };

      scanDom();

      diag.title = document.title || '';
      diag.hasUse = typeof (window.use && window.use('webSignUrl')) === 'function';
      diag.captcha = /验证码|captcha/i.test(diag.title) || !!document.querySelector('#captcha_container,.captcha_verify_container,.captcha-verify-container');

      if (!map.size) {
        // 找「收藏夹」tab：叶子文本全等优先，其次 role=tab / data-e2e 里带 favorite、或文本包含「收藏夹」
        const pick = new Set();
        const addCands = (nodes) => {
          for (const el of nodes) {
            if (!el || !el.isConnected) continue;
            pick.add(el);
            // 一起点它最近的、看起来可点的祖先（真 tab 通常挂在外层）
            let up = el.parentElement;
            for (let d = 0; d < 3 && up; d += 1) { pick.add(up); up = up.parentElement; }
          }
        };
        addCands(Array.from(document.querySelectorAll('span, div, a, p')).filter((el) => {
          if (el.children && el.children.length) return false;
          const t = (el.textContent || '').replace(/\\s+/g, '').trim();
          return t === '收藏夹' || t.indexOf('收藏夹') === 0;
        }));
        addCands(Array.from(document.querySelectorAll('[role="tab"], [data-e2e*="favorite"], [data-e2e*="collect"]')).filter((el) => {
          const t = (el.textContent || '').replace(/\\s+/g, '').trim();
          return t && t.length <= 12 && /收藏夹|合集|收藏/.test(t);
        }));
        const cands = Array.from(pick).slice(0, 12);
        diag.tabs = cands.slice(0, 8).map((el) => (el.textContent || '').trim().slice(0, 20));
        const resStart = performance.getEntriesByType('resource').length;
        let tries = 0;
        for (const el of cands) {
          if ((el.textContent || '').indexOf('收藏夹') < 0) continue;
          if (tries >= 6) break;
          tries += 1;
          try {
            const a = el.closest ? el.closest('a') : null;
            const guard = (ev) => { try { ev.preventDefault(); } catch (e) {} };
            if (a) a.addEventListener('click', guard, true);
            const fire = (t, type) => {
              try {
                const C = type.indexOf('pointer') === 0 ? (window.PointerEvent || window.MouseEvent) : window.MouseEvent;
                t.dispatchEvent(new C(type, { bubbles: true, cancelable: true, view: window, button: 0, pointerType: 'mouse' }));
              } catch (e) {}
            };
            try { el.scrollIntoView({ block: 'center' }); } catch (e) {}
            fire(el, 'pointerdown'); fire(el, 'mousedown'); fire(el, 'pointerup'); fire(el, 'mouseup');
            try { el.click(); } catch (e) {}
            diag.tabClicked += 1;
            if (a) setTimeout(() => { try { a.removeEventListener('click', guard, true); } catch (e) {} }, 3000);
          } catch (e) {}
          await wait(900);
          if (map.size) break;
        }
        if (diag.tabClicked) {
          diag.hrefAfter = location.href;
          await wait(2200);
          scanDom();
          try {
            const all = performance.getEntriesByType('resource').map((r) => r.name);
            diag.resAfter = all.slice(resStart).filter((u) => /collect|favor|folder/i.test(u)).slice(-8).map((u) => u.slice(0, 240));
          } catch (e) {}
          if (!map.size) {
            try {
              diag.emptyNotice = /暂无收藏夹/.test(document.body.innerText || '');
              const pn = document.querySelector('[data-e2e="user-favorite-list"], [data-e2e="scroll-list"]');
              diag.panelHtml = pn ? String(pn.outerHTML || '').slice(0, 1200) : '';
            } catch (e) {}
          }
        }
      }

      if (!map.size) {
        for (const g of ['__INITIAL_STATE__', '_ROUTER_DATA', '__NEXT_DATA__', '__NUXT__']) {
          if (window[g]) { diag.globals.push(g); try { walk(window[g], 0); } catch (e) {}
          }
        }
      }

      // 最后一招：页面自己请求过收藏夹列表接口，拿到那个 URL 用凭据重放一次，直接从 JSON 里挖
      if (!map.size) {
        try {
          const urls = performance.getEntriesByType('resource').map((r) => r.name)
            .filter((u) => /folder|collect|favor/i.test(u) && new RegExp("aweme/|api|web/").test(u));
          for (const u of urls.slice(-6).reverse()) {
            try {
              const r = await fetch(u, { credentials: 'include' });
              if (!r || !r.ok) continue;
              const j = await r.json();
              walk(j, 0);
              if (map.size) { diag.note = 'via-api:' + u.slice(0, 160); break; }
            } catch (e) { /* 下一个 */ }
          }
        } catch (e) { /* ignore */ }
      }

      for (let round = 0; round < 6 && !map.size; round += 1) {
        const lis = document.querySelectorAll('ul[data-e2e="scroll-list"] > li, [data-e2e="scroll-list"] li');
        const last = lis[lis.length - 1];
        if (last) { try { last.scrollIntoView({ block: 'end' }); } catch (e) {} }
        window.scrollBy(0, 1600);
        await wait(1300);
        scanDom();
      }

      if (!map.size) {
        try {
          const res = performance.getEntriesByType('resource').map((r) => r.name).filter((u) => /collect|favor|folder/i.test(u));
          diag.res = res.slice(-8).map((u) => u.slice(0, 220));
          diag.sample = (document.body.innerText || '').replace(/\\s+/g, ' ').slice(0, 300);
        } catch (e) {}
      }

      return JSON.stringify({ folders: Array.from(map.values()), diag: diag });
      } catch (err) {
        try { diag.err = String((err && err.stack) || err).slice(0, 700); } catch (e) {}
        return JSON.stringify({ folders: [], diag: diag, err: diag.err || 'unknown' });
      }
    })()`;
    try {
      const raw = await wv.executeJavaScript(js, true);
      const j = JSON.parse(raw || "{}");
      const folders = Array.isArray(j.folders) ? j.folders : [];
      this._favFolderDiag = j.diag || null;
      if (!folders.length && this._favFolderDiag) {
        console.debug("[vns] 收藏夹为空，诊断：", JSON.stringify(this._favFolderDiag).slice(0, 800));
        this.writeFavFolderDiag(j.diag).catch(() => {});
      }
      // 成败都留一份诊断：成功时能看到实际命中的 tab/接口，方便以后加固
      this.writeFavFolderProbe({
        tag: folders.length ? "load-douyin-folders-ok" : "load-douyin-folders-empty",
        at: new Date().toISOString(),
        count: folders.length,
        folders: folders.slice(0, 20),
        diag: this._favFolderDiag,
      }).catch(() => {});
      return folders;
    } catch (e) {
      console.debug("[vns] 读收藏夹失败", e.message);
      this.writeFavFolderProbe({ tag: "load-douyin-folders-error", at: new Date().toISOString(), error: String((e && e.message) || e) }).catch(() => {});
      return [];
    }
  }

  /** 收藏夹读取失败时的诊断落地，方便用户把文件发回来 */
  async writeFavFolderDiag(diag) {
    try {
      const adapter = this.app.vault.adapter;
      if (!(await adapter.exists(".vns"))) await adapter.mkdir(".vns");
      await adapter.write(".vns/fav-folder-diag.json", JSON.stringify({ at: new Date().toISOString(), diag }, null, 2));
    } catch (e) { /* ignore */ }
  }

  /** 点进第 index 个收藏夹，把网格里的视频 id 收集出来（含向下滚动） */
  async loadDouyinFolderIds(wv, target) {
    const isId = typeof target === "string" && /^\d{6,}$/.test(target);
    const sel = isId ? `id` : `idx`;
    const arg = isId ? `'${target}'` : String(Number(target) || 0);
    const js = `(async () => {
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      const seen = () => {
        const s = new Set();
        for (const a of Array.from(document.querySelectorAll('a[href*="/video/"]'))) {
          const h = String(a.getAttribute('href'));
          const i0 = h.indexOf('/video/');
          if (i0 < 0) continue;
          let n = '';
          for (const ch of h.slice(i0 + 7)) { if (ch >= '0' && ch <= '9') n += ch; else break; }
          if (n.length >= 6) s.add(n);
        }
        return s;
      };
      const folderIdOf = (li) => {
        const k = Object.keys(li).find((x) => x.indexOf('__reactFiber$') === 0);
        let node = k ? li[k] : null;
        for (let i = 0; i < 10 && node; i += 1) {
          const p = node.memoizedProps;
          const info = p && (p.itemInfo || p.data);
          if (info && info.collectionFolderId) return String(info.collectionFolderId);
          node = node.return;
        }
        return '';
      };
      for (let i = 0; i < 25; i += 1) {
        if (document.querySelectorAll('ul[data-e2e="scroll-list"] > li').length) break;
        await wait(1000);
      }
      const mode = '${sel}';
      const want = ${arg};
      let li = null;
      if (mode === 'id') {
        for (let round = 0; round < 12 && !li; round += 1) {
          const lis = Array.from(document.querySelectorAll('ul[data-e2e="scroll-list"] > li'));
          for (const cand of lis) { if (folderIdOf(cand) === want) { li = cand; break; } }
          if (li) break;
          const last = lis[lis.length - 1];
          if (last) { try { last.scrollIntoView({ block: 'end' }); } catch (e) {} }
          window.scrollBy(0, 1400);
          await wait(1200);
        }
      } else {
        li = Array.from(document.querySelectorAll('ul[data-e2e="scroll-list"] > li'))[want];
      }
      if (!li) return JSON.stringify({ err: 'no-folder' });
      try { performance.clearResourceTimings(); } catch (e) {}
      try { li.scrollIntoView({ block: 'center' }); } catch (e) {}
      await wait(700);
      const el = li.querySelector('.pZnOIHUE') || li;
      const r = el.getBoundingClientRect();
      const o = { bubbles: true, cancelable: true, view: window, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 };
      ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click'].forEach((t) => {
        try { el.dispatchEvent(new (t.indexOf('pointer') === 0 ? PointerEvent : MouseEvent)(t, o)); } catch (e) {}
      });
      let ids = seen();
      for (let i = 0; i < 20 && ids.size <= 12; i += 1) { await wait(1000); ids = seen(); }
      const findScroller = () => {
        let el = document.querySelector('a[href*="/video/"]');
        while (el && el !== document.body) {
          const cs = getComputedStyle(el);
          if ((cs.overflowY === 'auto' || cs.overflowY === 'scroll') && el.scrollHeight > el.clientHeight + 80) return el;
          el = el.parentElement;
        }
        return null;
      };
      const scroller = findScroller();
      let idle = 0;
      for (let round = 0; round < 60; round += 1) {
        if (ids.size >= 80) break;
        const before = ids.size;
        if (scroller) {
          scroller.scrollTop = scroller.scrollHeight;
        } else {
          window.scrollBy(0, 1200);
        }
        const last = document.querySelector('a[href*="/video/"]:last-of-type');
        if (last) { try { last.scrollIntoView({ block: 'end' }); } catch (e) {} }
        await wait(900);
        ids = seen();
        if (ids.size <= before) {
          idle += 1;
          if (idle >= 4) break;
        } else {
          idle = 0;
        }
      }
      return JSON.stringify({ ids: Array.from(ids), href: location.href, count: ids.size });
    })()`;
    try {
      const raw = await wv.executeJavaScript(js, true);
      return JSON.parse(raw || "{}");
    } catch (e) {
      return { err: String(e.message || e) };
    }
  }

  /** 收藏夹内分页取列表：页面自己会调 /aweme/v1/web/collects/video/list/，复用它的参数 + 出签后翻页 */
  /**
   * 在抖音页面里装一个网络探针：包一层 fetch / XMLHttpRequest，
   * 把页面自己发出的 aweme 列表响应（收藏夹视频、收藏视频…）记到 window.__vnsTap。
   * 这样就不用猜接口地址了——页面怎么拉，我们就怎么拿。
   */
  async installDouyinTap(wv) {
    const js = `(() => {
      if (window.__vnsTap && window.__vnsTap.v === 4) return 'already';
      window.__vnsTap = { v: 4, fid: '', pin: '', urls: [], recs: [], items: [], hasMore: true, at: 0 };
      const absorb = (u, text) => {
        // 每次读 window.__vnsTap：旧包装器(闭包)也能把数据写进新版本的对象里
        const T = window.__vnsTap;
        if (!T || T.v !== 4 || !text || text.indexOf('aweme_list') < 0) return;
        const us = String(u);
        try { T.urls.push(us.slice(0, 1200)); if (T.urls.length > 40) T.urls.shift(); } catch (e) {}
        try {
          const j = JSON.parse(text);
          const list = j.aweme_list || [];
          try {
            const rec = { u: us.slice(0, 1200), list: list, hasMore: j.has_more, at: Date.now(), fid: '', cur: 0 };
            const mf = us.match(/[?&]collects_id=([^&]+)/);
            if (mf) { try { rec.fid = decodeURIComponent(mf[1]); } catch (e) { rec.fid = mf[1]; } }
            const mc = us.match(/[?&]cursor=(\\d+)/);
            if (mc) rec.cur = Number(mc[1]) || 0;
            T.recs.push(rec);
            // 上限 60 条；满了先扔「别的夹」的，别把当前正看的夹第 1 页挤掉
            while (T.recs.length > 60) {
              let ix = -1;
              for (let i = 0; i < T.recs.length; i += 1) {
                const r0 = T.recs[i];
                if (!r0 || String(r0.fid || '') !== String(T.pin || '')) { ix = i; break; }
              }
              if (ix < 0) ix = 0;
              T.recs.splice(ix, 1);
            }
          } catch (e) {}
          const seen = {};
          for (const x of T.items) { if (x && x.aweme_id) seen[String(x.aweme_id)] = 1; }
          for (const raw of list) {
            const it = raw && raw.aweme_info ? raw.aweme_info : raw;
            const id = String((it && it.aweme_id) || '');
            if (!id || seen[id]) continue;
            seen[id] = 1;
            T.items.push(it);
          }
          if (typeof j.has_more !== 'undefined') T.hasMore = !!j.has_more;
          T.at = Date.now();
        } catch (e) {}
      };
      try {
        const of = window.fetch;
        if (typeof of === 'function' && (!of.__vnsTap || of.__vnsTap < 4)) {
          const nf = function () {
            const p = of.apply(this, arguments);
            try {
              const a0 = arguments[0];
              const u = String((a0 && (a0.url || a0)) || '');
              if (u.indexOf('/aweme/v1/web/') >= 0 && p && p.then) {
                p.then((r) => { try { r.clone().text().then((t) => absorb(u, t)).catch(() => {}); } catch (e) {} }).catch(() => {});
              }
            } catch (e) {}
            return p;
          };
          nf.__vnsTap = 4;
          window.fetch = nf;
        }
      } catch (e) {}
      try {
        const P = XMLHttpRequest.prototype;
        if (!P.__vnsTapOpen || P.__vnsTapOpen < 4) {
          const XO = P.open;
          P.open = function (m, u) { try { this.__vnsUrl = u; } catch (e) {} return XO.apply(this, arguments); };
          P.__vnsTapOpen = 4;
        }
        if (!P.__vnsTapSend || P.__vnsTapSend < 4) {
          const XS = P.send;
          P.send = function () {
            try {
              this.addEventListener('load', () => {
                try {
                  const u = String(this.__vnsUrl || this.responseURL || '');
                  if (u.indexOf('/aweme/v1/web/') >= 0) absorb(u, this.responseText);
                } catch (e) {}
              });
            } catch (e) {}
            return XS.apply(this, arguments);
          };
          P.__vnsTapSend = 4;
        }
      } catch (e) {}
      return 'installed';
    })()`;
    try { return await wv.executeJavaScript(js, true); } catch (e) { return "err:" + String((e && e.message) || e); }
  }

  /**
   * 读某个收藏夹（分类）里的视频。
   * 不再猜接口：点开分类卡片 → 探针自动吸收页面真实请求 → 需要更多就滚动触发下一页。
   * 返回 { ok, items, ids, cursor, hasMore, total, seen, urls, err }
   */
  async fetchDouyinFolderPage(wv, folderId, cursor, count, opts) {
    const fid = String(folderId || "");
    const cur = Math.max(0, parseInt(cursor, 10) || 0);
    const cnt = Math.max(1, Math.min(20, parseInt(count, 10) || 20));
    // 夹的总数（来自夹列表）：用来判断「只抓到一部分」，别把部分显示成「没有更多了」
    const totalHint = Math.max(0, parseInt((opts && opts.totalHint), 10) || 0);
    await this.installDouyinTap(wv);
    const js = `(async () => {
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      const fid = ${JSON.stringify(fid)};
      const cur = ${cur};
      const cnt = ${cnt};
      const totalHint = ${totalHint};
      const out = { ok: false, tap: true };
      const T = window.__vnsTap;
      if (!T) { out.err = 'tap-missing'; return JSON.stringify(out); }
      if (!T.items) T.items = [];
      if (!T.urls) T.urls = [];
      T.pin = fid;
      const mapIt = (it) => {
        const v = it.video || {};
        const cover = (((v.cover || {}).url_list) || [])[0] || ((((v.origin_cover || {}).url_list) || [])[0]) || '';
        const playHi = (${PICK_PLAY_SRC})(v);
        const play = playHi;
        const imgs = (it.images || []).map((im) => ((im.url_list) || [])[0] || '').filter((x) => !!x);
        const dur = Number(v.duration || 0);
        const stat = it.statistics || {};
        return {
          id: String(it.aweme_id || ''),
          desc: String(it.desc || ''),
          author: String(((it.author || {}).nickname) || ''),
          time: Number(it.create_time || 0),
          dur: Math.round(dur > 1000 ? dur / 1000 : dur),
          cover: cover,
          play: playHi,
          imgs: imgs,
          type: imgs.length ? 'image' : 'video',
          digg: Number(stat.digg_count || 0),
          comment: Number(stat.comment_count || 0),
          collect: Number(stat.collect_count || 0)
        };
      };
      const folderIdOf = (li) => {
        const k = Object.keys(li).filter((x) => x.indexOf('__reactFiber$') === 0)[0];
        let node = k ? li[k] : null;
        for (let i = 0; i < 10 && node; i += 1) {
          const p = node.memoizedProps;
          const info = p && (p.itemInfo || p.data);
          if (info && info.collectionFolderId) return String(info.collectionFolderId);
          node = node.return;
        }
        return '';
      };
      const isGrid = () => {
        const lis = Array.from(document.querySelectorAll('ul[data-e2e="scroll-list"] > li'));
        for (const c of lis) { if (folderIdOf(c)) return true; }
        return false;
      };
      const tabCands = () => {
        const stack = [];
        const push = (e) => { if (e && e.isConnected && stack.indexOf(e) < 0) stack.push(e); };
        for (const e of Array.from(document.querySelectorAll('span,div,a,p,li'))) {
          const t = (e.textContent || '').trim();
          if (t && t.length <= 6 && t.indexOf('收藏夹') === 0) push(e);
        }
        for (const e of Array.from(document.querySelectorAll('[role="tab"],[data-e2e*="favorite"],[data-e2e*="collect"]'))) {
          const t = (e.textContent || '').trim();
          if (t && t.length <= 12 && t.indexOf('收藏夹') >= 0) push(e);
        }
        return stack;
      };
      const clickFavTab = async () => {
        const cands = tabCands();
        out.tabCands = cands.length;
        out.tabTexts = cands.slice(0, 8).map((e) => (e.textContent || '').trim().slice(0, 12));
        let n = 0;
        for (const el of cands.slice(0, 6)) {
          try { el.scrollIntoView({ block: 'center' }); } catch (e) {}
          await wait(250);
          const r = el.getBoundingClientRect();
          const o = { bubbles: true, cancelable: true, view: window, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 };
          for (const t of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']) {
            try { el.dispatchEvent(new (t.indexOf('pointer') === 0 ? PointerEvent : MouseEvent)(t, o)); } catch (e) {}
          }
          n += 1;
          await wait(1000);
          if (isGrid()) break;
        }
        out.tabClicked = n;
        await wait(1200);
        return n;
      };
      const openFolder = async () => {
        let triedTab = false;
        let backed = false;
        for (let round = 0; round < 22; round += 1) {
          const lis = Array.from(document.querySelectorAll('ul[data-e2e="scroll-list"] > li'));
          let li = null;
          for (const c of lis) { if (folderIdOf(c) === fid) { li = c; break; } }
          if (!li) {
            if (!triedTab) {
              triedTab = true;
              const n = await clickFavTab();
              if (n > 0) continue;
            }
            const inside = !isGrid() && document.querySelectorAll('a[href*="/video/"]').length > 6;
            if (!backed && inside) {
              backed = true;
              out.backed = true;
              try { history.back(); } catch (e) {}
              await wait(1800);
              continue;
            }
            const last = lis[lis.length - 1];
            if (last) { try { last.scrollIntoView({ block: 'end' }); } catch (e) {} }
            try { window.scrollBy(0, 1400); } catch (e) {}
            await wait(1200);
            continue;
          }
          if (li) {
            try { li.scrollIntoView({ block: 'center' }); } catch (e) {}
            await wait(500);
            const el = li.querySelector('.pZnOIHUE') || li;
            const r = el.getBoundingClientRect();
            const o = { bubbles: true, cancelable: true, view: window, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 };
            const guard = (ev) => { try { const a = ev.target && ev.target.closest ? ev.target.closest('a') : null; if (a) ev.preventDefault(); } catch (e) {} };
            document.addEventListener('click', guard, true);
            for (const t of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']) {
              try { el.dispatchEvent(new (t.indexOf('pointer') === 0 ? PointerEvent : MouseEvent)(t, o)); } catch (e) {}
            }
            await wait(700);
            document.removeEventListener('click', guard, true);
            out.opened = true;
            try { out.hrefAfter = location.href; } catch (e) {}
            return true;
          }
          const last = lis[lis.length - 1];
          if (last) { try { last.scrollIntoView({ block: 'end' }); } catch (e) {} }
          try { window.scrollBy(0, 1400); } catch (e) {}
          await wait(1200);
        }
        out.err = 'no-folder-card';
        out.urls = T.urls.slice(-8);
        return false;
      };
      // 只认「本收藏夹」的接口响应：/collects/video/list/?collects_id=<fid>。
      // 收藏页会并发刷新「全部收藏」(listcollection) 等别的 aweme_list 请求，
      // 以前一律收进 T.items，就把别的夹/全部收藏的视频混了进来。
      const fidOfUrl = (u) => {
        const s = String(u || '');
        if (s.indexOf('/collects/video/list') < 0) return '';
        let q = s.split('?')[1] || '';
        try { q = decodeURIComponent(q); } catch (e) {}
        const m = q.match(/(?:^|&)collects_id=([^&]+)/);
        return m ? String(m[1]) : '';
      };
      const ownRecs = () => (T.recs || []).filter((r) => r && fidOfUrl(r.u) === fid);
      const hasPage1 = () => ownRecs().some((r) => Number(r.cur) === 0);
      const owned = () => {
        const bag = [];
        const seen2 = {};
        for (const r of ownRecs()) {
          if (typeof r.hasMore !== 'undefined') T.hasMore = !!r.hasMore;
          for (const raw of (r.list || [])) {
            const it = raw && raw.aweme_info ? raw.aweme_info : raw;
            const id = String((it && it.aweme_id) || '');
            if (!id || seen2[id]) continue;
            seen2[id] = 1;
            bag.push(it);
          }
        }
        return bag;
      };
      if (String(T.fid || '') !== fid) {
        T.fid = fid;
        // 换夹只清「别的夹」的缓存，本夹的历史响应留用（页面有时命中缓存不再发请求）
        T.recs = (T.recs || []).filter((r) => r && fidOfUrl(r.u) === fid);
        T.urls = [];
        T.hasMore = true;
      }
      let own = owned();
      if (!own.length) {
        const ok = await openFolder();
        if (!ok) return JSON.stringify(out);
        for (let i = 0; i < 16 && !owned().length; i += 1) await wait(700);
        own = owned();
        if (!own.length) {
          // 页面始终没发本夹的接口请求：宁可不显示，也不把别的夹视频混进来
          out.err = 'no-folder-response';
          out.urls = (T.recs || []).map((r) => String((r && r.u) || '').slice(0, 200)).slice(-8);
          return JSON.stringify(out);
        }
      }
      // 只抓到第 2 页之后（第 1 页响应被挤出缓冲 / 页面还没发）：回列表重点一次本夹，逼页面重发第 1 页
      if (cur === 0 && !hasPage1() && own.length) {
        for (let t = 0; t < 2 && !hasPage1(); t += 1) {
          try { history.back(); } catch (e) {}
          await wait(1000);
          const ok2 = await openFolder();
          out.reopened = (out.reopened || 0) + 1;
          for (let i = 0; i < 10 && !hasPage1(); i += 1) await wait(700);
          if (!ok2 && !hasPage1()) break;
        }
        try { out.err = ''; } catch (e) {}
        own = owned();
        if (!own.length) { out.err = 'no-folder-response'; return JSON.stringify(out); }
      }
      const scroller = () => {
        let el = document.querySelector('a[href*="/video/"]');
        while (el && el !== document.body) {
          const cs = getComputedStyle(el);
          if ((cs.overflowY === 'auto' || cs.overflowY === 'scroll') && el.scrollHeight > el.clientHeight + 40) return el;
          el = el.parentElement;
        }
        return null;
      };
      const wantEnd = cur + cnt;
      for (let round = 0; round < 5 && own.length < wantEnd && T.hasMore !== false; round += 1) {
        const s = scroller();
        if (s) { try { s.scrollBy(0, Math.round(s.clientHeight * 0.9)); } catch (e) {} }
        try { window.scrollBy(0, Math.round(window.innerHeight * 0.8)); } catch (e) {}
        await wait(1700);
      }
      const all = owned();
      const slice = all.slice(cur, cur + cnt).map(mapIt).filter((x) => x && x.id);
      const totalKnown = Math.max(all.length, totalHint);
      out.seen = all.length;
      out.items = slice;
      out.ids = slice.map((x) => x.id);
      out.cursor = cur + slice.length;
      // 诚实分页：总数已知时没抓满就是「还有更多」，绝不把「只抓到一部分」显示成「没有更多了」
      out.hasMore = (cur + slice.length) < totalKnown || T.hasMore !== false;
      out.total = totalKnown;
      out.page1 = hasPage1();
      out.recs = ownRecs().length;
      out.urls = T.urls.slice(-6);
      if (slice.length) { out.ok = true; out.err = ''; }
      else out.err = all.length ? 'no-more' : 'tap-empty';
      return JSON.stringify(out);
    })()`;
    try {
      const raw = await wv.executeJavaScript(js, true);
      const j = JSON.parse(raw || "{}");
      if (!j.ok && j.err) {
        try {
          await this.writeFavFolderProbe({
            tag: "folder-page-" + j.err,
            at: new Date().toISOString(),
            folderId: fid,
            cursor: cur,
            count: cnt,
            opened: !!j.opened,
            backed: !!j.backed,
            hrefAfter: j.hrefAfter || "",
            seen: j.seen || 0,
            urls: j.urls || []
          });
        } catch (e) { /* 诊断失败不影响主流程 */ }
      }
      return j;
    } catch (e) {
      return { ok: false, err: String(e.message || e) };
    }
  }

  /** 逐个取作品详情（页内 detail 接口，无需额外签名） */
  async fetchDouyinDetails(wv, ids) {
    const list = (ids || []).slice(0, 60);
    const js = `(async () => {
      const out = [];
      const P = 'device_platform=webapp&aid=6383&channel=channel_pc_web&pc_client_type=1&pc_libra_divert=Windows&update_version_code=170400&version_code=170400&version_name=17.4.0&cookie_enabled=true&platform=PC';
      for (const id of ${JSON.stringify(list)}) {
        try {
          const r = await fetch('https://www.douyin.com/aweme/v1/web/aweme/detail/?' + P + '&aweme_id=' + id, { credentials: 'include' });
          const t = await r.text();
          const j = JSON.parse(t);
          const d = j && j.aweme_detail;
          if (!d) { out.push({ id: id, broken: true }); continue; }
          const v = d.video || {};
          const cover = (((v.cover || {}).url_list) || [])[0] || ((((v.origin_cover || {}).url_list) || [])[0]) || '';
          const playHi = (${PICK_PLAY_SRC})(v);
        const play = playHi;
          const imgs = (d.images || []).map((im) => (((im.url_list) || [])[0] || '')).filter(Boolean);
          const dur = Number(v.duration || 0);
          out.push({
            id: String(d.aweme_id || id),
            desc: String(d.desc || ''),
            author: String(((d.author || {}).nickname) || ''),
            time: Number(d.create_time || 0),
            dur: Math.round(dur > 1000 ? dur / 1000 : dur),
            cover: cover,
            play: playHi,
            imgs: imgs,
            type: (imgs.length ? 'image' : 'video'),
            digg: Number(((d.statistics || {}).digg_count) || 0),
            comment: Number(((d.statistics || {}).comment_count) || 0),
            collect: Number(((d.statistics || {}).collect_count) || 0),
          });
        } catch (e) {
          out.push({ id: id, broken: true });
        }
        await new Promise((r) => setTimeout(r, 120));
      }
      return JSON.stringify(out);
    })()`;
    try {
      const raw = await wv.executeJavaScript(js, true);
      return JSON.parse(raw || "[]");
    } catch (e) {
      console.debug("[vns] 取详情失败", e.message);
      return [];
    }
  }


  /** 自测：收藏夹列表 -> 点进去 -> 抓 id -> 取详情（结果写临时文件） */
  async runFavFolderSelftest(idx) {
    const out = { at: new Date().toISOString(), codeVersion: "favfolder-test-1" };
    const modal = new Modal(this.app);
    const wv = document.createElement("webview");
    wv.setAttribute("partition", DOUYIN_PARTITION);
    wv.setAttribute("src", this.douyinFolderUrl());
    wv.style.width = "100%";
    wv.style.height = "100%";
    modal.onOpen = () => {
      modal.contentEl.addClass("vns-douyin-modal");
      modal.contentEl.createEl("h3", { text: "收藏夹自测" });
      const box = modal.contentEl.createDiv({ cls: "vns-douyin-frame" });
      box.appendChild(wv);
    };
    modal.onClose = () => { try { wv.remove(); } catch (e) {} modal.contentEl.empty(); };
    modal.open();
    out.signer = await this.waitFavSigner(wv, 50000);
    await new Promise((r) => setTimeout(r, 5000));
    const folders = await this.loadDouyinFolders(wv);
    out.folders = folders.slice(0, 8).map((f) => ({ name: f.name, total: f.total }));
    out.folderCount = folders.length;
    const i = typeof idx === "number" && idx >= 0 ? idx : 0;
    out.picked = folders[i] ? folders[i].name : "";
    const got = await this.loadDouyinFolderIds(wv, i);
    out.ids = (got && got.ids || []).slice(0, 10);
    out.idCount = (got && got.ids || []).length;
    out.idsErr = got && got.err;
    let items = [];
    if (out.idCount) items = await this.fetchDouyinDetails(wv, (got.ids || []).slice(0, 6));
    out.items = items.map((it) => ({ id: it.id, t: String(it.desc || "").slice(0, 24), a: it.author, dur: it.dur, type: it.type, play: !!(it.play || "").length, broken: !!it.broken }));
    try {
      writeTmpJson("vns-favfolder-test.json", out);
    } catch (e) { /* ignore */ }
    try { modal.close(); } catch (e) { /* ignore */ }
  }


  /** 自测：从收藏夹取第一条，按新模板生成笔记（验证属性精简 + 无附件） */
  async runFavGenSelftest(idx, k) {
    const out = { at: new Date().toISOString(), codeVersion: "favgen-test-1" };
    const modal = new Modal(this.app);
    const wv = document.createElement("webview");
    wv.setAttribute("partition", DOUYIN_PARTITION);
    wv.setAttribute("src", this.douyinFolderUrl());
    wv.style.width = "100%";
    wv.style.height = "100%";
    modal.onOpen = () => {
      modal.contentEl.addClass("vns-douyin-modal");
      modal.contentEl.createEl("h3", { text: "收藏夹生成自测" });
      const box = modal.contentEl.createDiv({ cls: "vns-douyin-frame" });
      box.appendChild(wv);
    };
    modal.onClose = () => { try { wv.remove(); } catch (e) {} modal.contentEl.empty(); };
    modal.open();
    out.signer = await this.waitFavSigner(wv, 50000);
    await new Promise((r) => setTimeout(r, 5000));
    const got = await this.loadDouyinFolderIds(wv, typeof idx === "number" && idx >= 0 ? idx : 0);
    const ids = (got && got.ids) || [];
    out.idCount = ids.length;
    const kk = Number.isFinite(Number(k)) && Number(k) >= 0 ? Number(k) : 0;
    const items = await this.fetchDouyinDetails(wv, ids.slice(kk, kk + 3));
    const item = (items || []).find((x) => x && x.id && !x.broken);
    out.item = item ? { id: item.id, author: item.author, type: item.type, dur: item.dur } : null;
    if (item) {
      try {
        const path = await this.importFavItem(item, "light", { reason: "selftest", summarize: true });
        out.notePath = String(path || "");
        const file = path ? this.app.vault.getAbstractFileByPath(path) : null;
        if (file) out.head = (await this.app.vault.read(file)).slice(0, 700);
        const attach = this.app.vault.getAbstractFileByPath("抖音收藏/附件");
        out.hasAttachFolder = !!attach;
        out.head = out.head || "";
        if (path) {
          await this.app.workspace.openLinkText(path, "", false);
          out.opened = true;
          await new Promise((r) => setTimeout(r, 5000));
          const leaf = this.app.workspace.getLeavesOfType(VIEW_TYPE_PLAYER)[0];
          out.playerOpen = !!leaf;
          if (leaf && leaf.view && leaf.view.containerEl) {
            const root = leaf.view.containerEl;
            const v = root.querySelector("video");
            out.video = v ? { ready: v.readyState, dur: Math.round(v.duration || 0), err: v.error ? v.error.code : 0, paused: v.paused, srcHead: String(v.src || "").slice(0, 80) } : null;
            out.ctlNative = !!root.querySelector(".vns-ctl");
            out.ctlWebview = !!root.querySelector(".vns-wv-ctl");
          }
        }
      } catch (e) { out.genErr = String(e.message || e); }
    }
    try {
      writeTmpJson("vns-favgen-test.json", out);
    } catch (e) { /* ignore */ }
    try { modal.close(); } catch (e) { /* ignore */ }
  }


  /** 自测：选片界面切到某个收藏夹 -> 列表刷新 -> 点开第一条（笔记 + 播放器） */
  async runFavSwitchSelftest(idx) {
    const out = { at: new Date().toISOString(), codeVersion: "favswitch-test-1" };
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const modal = await this.openFavGallery();
    for (let i = 0; i < 30; i += 1) { await wait(1000); if (modal.items && modal.items.length) break; }
    out.itemsAll = modal.items.length;
    for (let i = 0; i < 40; i += 1) { await wait(1000); if (modal.folders && modal.folders.length) break; }
    out.folders = (modal.folders || []).length;
    const i0 = typeof idx === "number" && idx >= 0 && idx < (modal.folders || []).length ? idx : 0;
    const folder = (modal.folders || [])[i0];
    out.picked = folder ? { name: folder.name, total: folder.total } : null;
    if (folder) {
      await modal.switchSource(folder.id);
      for (let i = 0; i < 60; i += 1) { await wait(1000); if (modal.items && modal.items.length) break; }
      out.itemsFolder = modal.items.length;
      out.sourceName = modal.sourceName || "";
      out.status = (modal.statusEl && modal.statusEl.textContent) || "";
      const first = modal.items[0];
      out.first = first ? { id: first.id, type: first.type, dur: first.dur, author: first.author } : null;
      if (first) {
        try { await modal.openItem(first); out.opened = true; } catch (e) { out.openErr = String(e.message || e); }
        await wait(4000);
        const leaf = this.app.workspace.getLeavesOfType(VIEW_TYPE_PLAYER)[0];
        out.playerOpen = !!leaf;
        out.activeNote = (this.app.workspace.getActiveFile() || {}).path || "";
        if (leaf && leaf.view) {
          out.ctlExists = !!leaf.view.containerEl.querySelector(".vns-wv-ctl");
          out.ctlButtons = Array.from(leaf.view.containerEl.querySelectorAll(".vns-wv-ctl button")).map((b) => b.textContent).slice(0, 6);
          out.slider = !!leaf.view.containerEl.querySelector(".vns-wv-ctl input[type=range]");
        }
      }
    }
    try { modal.close(); } catch (e) { /* ignore */ }
    try {
      writeTmpJson("vns-favswitch-test.json", out);
    } catch (e) { /* ignore */ }
  }


  /** 探测：进入收藏夹后页面自己调了哪些接口（用于找可分页的列表 API） */
  async runFolderApiProbe() {
    const out = { at: new Date().toISOString(), codeVersion: "folderapi-1" };
    const modal = new Modal(this.app);
    const wv = document.createElement("webview");
    wv.setAttribute("partition", DOUYIN_PARTITION);
    wv.setAttribute("src", this.douyinFolderUrl());
    wv.style.width = "100%";
    wv.style.height = "100%";
    modal.onOpen = () => {
      modal.contentEl.addClass("vns-douyin-modal");
      modal.contentEl.createEl("h3", { text: "收藏夹接口探测" });
      const box = modal.contentEl.createDiv({ cls: "vns-douyin-frame" });
      box.appendChild(wv);
    };
    modal.onClose = () => { try { wv.remove(); } catch (e) {} modal.contentEl.empty(); };
    modal.open();
    out.signer = await this.waitFavSigner(wv, 50000);
    await new Promise((r) => setTimeout(r, 5000));
    try {
      await wv.executeJavaScript(`(() => { performance.clearResourceTimings(); return 1; })()`, true);
    } catch (e) { /* ignore */ }
    const got = await this.loadDouyinFolderIds(wv, 0);
    out.ids = (got && got.ids || []).length;
    await new Promise((r) => setTimeout(r, 6000));
    try {
      const raw = await wv.executeJavaScript(`(() => {
        const urls = (performance.getEntriesByType('resource') || []).map((e) => e.name).filter((u) => u.indexOf('/aweme/v1/web/') >= 0);
        const uniq = [];
        for (const u of urls) { const k = u.split('?')[0]; if (!uniq.some((x) => x.split('?')[0] === k)) uniq.push(u); }
        return JSON.stringify(uniq.map((u) => u.slice(0, 400)));
      })()`, true);
      out.apis = JSON.parse(raw || "[]");
    } catch (e) { out.apiErr = String(e.message || e); }
    try {
      writeTmpJson("vns-folderapi.json", out);
    } catch (e) { /* ignore */ }
    try { modal.close(); } catch (e) { /* ignore */ }
  }


  /** 探测：收藏夹分页接口（collects/video/list）能否翻页 */
  async runFolderPageProbe() {
    const out = { at: new Date().toISOString(), codeVersion: "folderpage-1" };
    const modal = new Modal(this.app);
    const wv = document.createElement("webview");
    wv.setAttribute("partition", DOUYIN_PARTITION);
    wv.setAttribute("src", this.douyinFolderUrl());
    wv.style.width = "100%";
    wv.style.height = "100%";
    modal.onOpen = () => {
      modal.contentEl.addClass("vns-douyin-modal");
      modal.contentEl.createEl("h3", { text: "收藏夹分页探测" });
      const box = modal.contentEl.createDiv({ cls: "vns-douyin-frame" });
      box.appendChild(wv);
    };
    modal.onClose = () => { try { wv.remove(); } catch (e) {} modal.contentEl.empty(); };
    modal.open();
    out.signer = await this.waitFavSigner(wv, 50000);
    await new Promise((r) => setTimeout(r, 5000));
    const folders = await this.loadDouyinFolders(wv);
    const folder = folders[0];
    out.folder = folder ? { name: folder.name, total: folder.total } : null;
    if (folder) {
      await this.loadDouyinFolderIds(wv, folder.id);
      const p1 = await this.fetchDouyinFolderPage(wv, folder.id, 0, 20);
      out.page1 = { ok: p1.ok, err: p1.err, status: p1.status, head: p1.head, raw: p1.raw, hasMore: p1.hasMore, cursor: p1.cursor, ids: (p1.ids || []).length };
      if (p1.ok) {
        const p2 = await this.fetchDouyinFolderPage(wv, folder.id, p1.cursor, 20);
        out.page2 = { ok: p2.ok, err: p2.err, raw: p2.raw, hasMore: p2.hasMore, cursor: p2.cursor, ids: (p2.ids || []).length };
        const set1 = new Set(p1.ids || []);
        out.overlap = (p2.ids || []).filter((x) => set1.has(x)).length;
        out.sampleIds = (p1.ids || []).slice(0, 3);
      }
    }
    try {
      writeTmpJson("vns-folderpage.json", out);
    } catch (e) { /* ignore */ }
    try { modal.close(); } catch (e) { /* ignore */ }
  }


  /** 自测：笔记播放器取直链 */
  async runPlayerProbe(id) {
    const out = { at: new Date().toISOString(), codeVersion: "player-1", id: id || "7694208815356979121" };
    try {
      const r = await this.resolveDouyinPlay(out.id);
      out.err = r && r.err;
      out.dur = r && r.dur;
      out.hasCover = !!(r && r.cover);
      out.urlCount = (r && r.urls || []).length;
      out.firstUrl = String(((r && r.urls) || [])[0] || "").slice(0, 160);
      out.urlsHead = ((r && r.urls) || []).slice(0, 4).map((u) => String(u).slice(0, 90));
      out.urlsFull = ((r && r.urls) || []).slice(0, 3);
      // 占位片过滤自检：给一组「占位 + 真链」，看 pick 是否只落回真链
      const PH = "https://lf-douyin-pc-web.douyinstatic.com/obj/douyin-pc-web/uuu_265.mp4";
      const realOne = ((r && r.urls) || [])[0] || "";
      out.pickFromPlaceholderOnly = this.pickDouyinMedia({ mediaUrls: [PH], src: PH });
      out.pickWithReal = this.pickDouyinMedia({ mediaUrls: [PH, realOne] }).slice(0, 80);
      out.isRealPlaceholder = isRealPlayUrl(PH);
      out.isRealFirst = isRealPlayUrl(realOne);
    } catch (e) { out.err = String(e.message || e); }
    try {
      writeTmpJson("vns-player-probe.json", out);
    } catch (e) { /* ignore */ }
  }


  /** 自检：读笔记里播放器的 DOM 状态 */
  async runPlayerDomProbe() {
    const out = { at: new Date().toISOString(), codeVersion: "playerdom-1" };
    const leaf = this.app.workspace.getMostRecentLeaf();
    out.leaf = leaf && leaf.view ? leaf.view.getViewType() : "";
    const root = leaf && leaf.view && leaf.view.containerEl;
    if (!root) { out.err = "no-leaf"; } else {
      const players = Array.from(root.querySelectorAll(".vns-note-player"));
      out.players = players.length;
      out.videos = players.map((p) => {
        const v = p.querySelector("video");
        const hint = p.querySelector(".vns-note-hint");
        return {
          hasVideo: !!v,
          srcLen: v ? String(v.src || "").length : 0,
          srcHead: v ? String(v.src || "").slice(0, 90) : "",
          ready: v ? v.readyState : -1,
          dur: v ? Math.round(v.duration || 0) : -1,
          err: v && v.error ? v.error.code : 0,
          hint: hint ? hint.textContent : "",
          poster: v ? String(v.getAttribute("poster") || "").slice(0, 60) : ""
        };
      });
      const fences = Array.from(root.querySelectorAll("pre > code")).map((c) => String(c.textContent || "").slice(0, 40)).filter((t) => t.indexOf("vns-player") >= 0);
      out.rawFences = fences.length;
      // 播放器视图（不是笔记里的播放器）：直链失败时这里应该只有 .vns-empty，不该有 webview
      const pv = Array.from(this.app.workspace.getLeavesOfType(VIEW_TYPE_PLAYER) || [])
        .map((l) => l.view).find((v) => v && v.stage);
      if (pv) {
        out.playerView = {
          linkKind: (pv.link && pv.link.kind) || "",
          linkUrl: (pv.link && pv.link.url) || "",
          stageClasses: pv.stage.className,
          children: Array.from(pv.stage.children).map((c) => (c.tagName || "").toLowerCase() + "." + (c.className || "")),
          hasVideo: !!pv.stage.querySelector("video"),
          hasWebview: !!pv.stage.querySelector("webview"),
          webviewSrc: (() => { const w = pv.stage.querySelector("webview"); try { return w && w.getURL ? w.getURL() : (w && w.getAttribute("src")) || ""; } catch (e) { return ""; } })(),
          douyinUrls: (pv.douyinUrls || []).length,
          status: (pv.statusEl && pv.statusEl.textContent) || "",
        };
      }
    }
    try {
      writeTmpJson("vns-player-dom.json", out);
    } catch (e) { /* ignore */ }
  }

  /** 自检：伪渲染设置页 + 检查关键方法存在，结果写临时文件 */
  async runSelfTest() {
    const out = { at: new Date().toISOString(), codeVersion: "selftest-r2" };
    let settingsEl = null;   // 第一个 try 里渲染的设置页游离 DOM（第二个 try 的延时快照要用）
    try {
      const tab = new VnsSettingTab(this.app, this);
      const el = document.createElement("div");
      settingsEl = el;
      tab.containerEl = el;
      tab.display();
      out.settingsNodes = el.childElementCount;
      out.settingsHtmlLen = el.innerHTML.length;
      // 界面里绝不能出现密钥明文（设置页 HTML 会被自检/反馈带出去）
      const key = String(this.settings.llmApiKey || "");
      out.settingsHtmlHasSecret = !!key && el.innerHTML.includes(key);
      const secretRow = el.querySelector(".vns-secret-row");
      const secretInput = el.querySelector(".vns-secret-input");
      out.secretUI = {
        row: !!secretRow,
        inputType: secretInput ? secretInput.getAttribute("type") : "",
        stateText: (el.querySelector(".vns-secret-state") || {}).textContent || "",
      };
    } catch (e) { out.settingsError = String((e && e.message) || e); out.settingsStack = String(e && e.stack || "").slice(0, 600); }
    try {
      const ss = getSafeStorage();
      const probe = "vns-probe-key";
      const enc = encryptSecret(probe);
      const raw = (await this.loadData()) || {};
      const disk = String(raw.llmApiKey || "");
      out.secret = {
        safeStorage: !!ss,
        roundtrip: !!enc && decryptSecret(enc) === probe,
        prefix: SECRET_PREFIX,
        configured: !!this.settings.llmApiKey,
        diskEncrypted: isEncryptedSecret(disk),
        diskHasPlain: !!disk && !isEncryptedSecret(disk),
        status: this.secretStatus || null,
      };
    } catch (e) { out.secretError = String((e && e.message) || e); }
    try {
      const idx = await this.loadFavIndex();
      out.favIndexCount = Object.keys(idx).length;
      out.hasFetchFav = typeof this.fetchDouyinFavPage === "function";
      out.hasImportFav = typeof this.importFavItem === "function";
      out.hasModal = typeof DouyinFavSyncModal === "function";
    } catch (e) { out.favError = String((e && e.message) || e); }
    try {
      const fsx = nodeFs;
      writeTmpJson("vns-selftest.json", out);
      // 延时快照：设置页分区徽标是 setTimeout(0) 后补的，同步快照里看不到
      setTimeout(() => {
        try {
          if (!settingsEl) return;
          out.settingsHtmlLenLate = settingsEl.innerHTML.length;
          out.sectionCounts = Array.from(settingsEl.querySelectorAll(".vns-set-section")).map((s) => ({
            sec: s.dataset.sec,
            count: (s.querySelector(".vns-set-section-count") || {}).textContent || "",
          }));
          fsx.writeFileSync(nodePath.join(nodeOs.tmpdir(), "vns-settings.html"), settingsEl.innerHTML);
          writeTmpJson("vns-selftest.json", out);
        } catch (e2) { /* ignore */ }
      }, 900);
    } catch (e) { /* ignore */ }
  }

  /* ---------- 抖音收藏同步 ---------- */
  favIndexPath() { return ".vns/douyin-favorites.json"; }

  async loadFavIndex() {
    try {
      const adapter = this.app.vault.adapter;
      if (!(await adapter.exists(this.favIndexPath()))) return {};
      const data = JSON.parse((await adapter.read(this.favIndexPath())) || "{}");
      return data && typeof data === "object" ? data : {};
    } catch (e) { return {}; }
  }

  async saveFavIndex(index) {
    try {
      const adapter = this.app.vault.adapter;
      if (!(await adapter.exists(".vns"))) await adapter.mkdir(".vns");
      await writeTextAtomic(adapter, this.favIndexPath(), JSON.stringify(index));
    } catch (e) { console.debug("[vns] 收藏索引保存失败", e.message); }
  }

  /* ---------- 抖音收藏：本地缓存（打开即显示，后台再刷新） ---------- */
  favCachePath() { return ".vns/douyin-fav-cache.json"; }

  async loadFavCache() {
    // v3：旧版缓存由点击自动化写入，可能把别的收藏夹（或全部收藏）内容错记到某夹名下，整体作废一次
    // v4：v3 的收藏夹页也缓存了，但那是 0.9.13 串夹修复之前写进去的；本版开始「先铺缓存再刷新」会真的信它，再作废一次
    // v5：0.9.16 存在「换夹后旧请求晚到，结果被记到新夹名下」的竞态，缓存里可能有串夹条目，再整体作废一次
    const CACHE_V = 5;
    const empty = { v: CACHE_V, at: 0, folders: [], bySource: {} };
    try {
      const adapter = this.app.vault.adapter;
      if (!(await adapter.exists(this.favCachePath()))) return empty;
      const data = JSON.parse((await adapter.read(this.favCachePath())) || "{}");
      if (!data || typeof data !== "object") return empty;
      if (Number(data.v) !== CACHE_V) return empty;
      return {
        v: CACHE_V,
        at: Number(data.at) || 0,
        folders: Array.isArray(data.folders) ? data.folders : [],
        bySource: data.bySource && typeof data.bySource === "object" ? data.bySource : {},
        recent: Array.isArray(data.recent) ? data.recent.slice(0, 8) : []
      };
    } catch (e) { return empty; }
  }

  async saveFavCache(cache) {
    try {
      const adapter = this.app.vault.adapter;
      if (!(await adapter.exists(".vns"))) await adapter.mkdir(".vns");
      await adapter.write(this.favCachePath(), JSON.stringify(cache));
    } catch (e) { console.debug("[vns] 收藏缓存保存失败", e.message); }
  }

  /** 收藏缓存的内存副本，避免每次操作都读盘 */
  getFavCacheSync() {
    if (!this._favCache || this._favCache.v !== 5) this._favCache = { v: 5, at: 0, folders: [], bySource: {}, recent: [] };
    return this._favCache;
  }

  async putFavCache(part) {
    const cache = this.getFavCacheSync();
    if (part.folders) cache.folders = part.folders;
    if (part.source !== undefined && part.page) {
      cache.bySource[part.source] = part.page;
    }
    cache.v = 5;   // 必须是 5：loadFavCache 只认 v===5；v4 可能含 0.9.16 串夹写坏的条目
    cache.at = Date.now();
    this._favCache = cache;
    clearTimeout(this._favCacheT);
    this._favCacheT = setTimeout(() => { this.saveFavCache(cache).catch(() => {}); }, 400);
  }

  /** 记一下「最近打开过的收藏夹」，预取时优先热这几个 */
  touchFavRecent(fid) {
    try {
      const key = String(fid || "");
      if (!key) return;
      const cache = this.getFavCacheSync();
      const list = Array.isArray(cache.recent) ? cache.recent.map((x) => String(x)).filter((x) => x !== key) : [];
      cache.recent = [key, ...list].slice(0, 8);
      this._favCache = cache;
      clearTimeout(this._favCacheT);
      this._favCacheT = setTimeout(() => { this.saveFavCache(cache).catch(() => {}); }, 1200);
    } catch (e) { /* ignore */ }
  }

  /**
   * 后台预取：把最近打开过的几个收藏夹的第 1 页先拉进缓存（打开收藏窗口时触发一次）。
   * 串行、每个夹之间 1.5 秒、最多 favPrefetchMax 个；遇到风控立刻收手。
   * 前台正在读（_favLoadUntil 未过期）时先让路，避免两股请求同时打抖音。
   */
  async prefetchFavFolders(wv, opts) {
    opts = opts || {};
    if (this.settings.favPrefetch === false) return { ok: true, skipped: "off" };
    if (!wv) return { ok: false, skipped: "no-wv" };
    if (this._favPrefetchBusy) return { ok: true, skipped: "busy" };
    if (Number(this._favApiDownUntil || 0) > Date.now()) {
      return { ok: true, skipped: "api-down" };   // 直连刚失败过，别让预取白白占着签名器等 30 秒
    }
    this._favPrefetchBusy = true;
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const out = { tried: 0, done: 0, failed: 0, blocked: false };
    let apiFails = 0;
    try {
      const maxN = Math.max(0, Math.min(12, Number(opts.max) || Number(this.settings.favPrefetchMax) || 6));
      if (!maxN) return { ok: true, skipped: "off" };
      for (let i = 0; i < 120 && Date.now() < Number(this._favLoadUntil || 0); i++) await sleep(500);
      await sleep(opts.delay == null ? 2500 : Math.max(0, Number(opts.delay)));
      const cache = this.getFavCacheSync();
      const all = (Array.isArray(cache.folders) ? cache.folders : []).filter((f) => f && f.id !== undefined && String(f.id) !== "");
      if (!all.length) return { ok: true, skipped: "no-folders" };
      const recent = Array.isArray(cache.recent) ? cache.recent.map((x) => String(x)) : [];
      const byId = new Map(all.map((f) => [String(f.id), f]));
      const order = [];
      for (const id of recent) { const f = byId.get(id); if (f && !order.includes(f)) order.push(f); }
      const rest = all.filter((f) => !order.includes(f)).sort((a, b) => (Number(b.total) || 0) - (Number(a.total) || 0));
      for (const f of rest) order.push(f);
      for (const f of order) {
        if (out.tried >= maxN || out.blocked) break;
        const key = String(f.id);
        if (opts.exclude !== undefined && String(opts.exclude) === key) continue;   // 用户正在看的那个夹交给前台
        const page = cache.bySource ? cache.bySource[key] : null;
        const have = (page && Array.isArray(page.items)) ? page.items.length : 0;
        const total = Number(f.total || 0) || 0;
        const covered = have >= Math.min(20, total || 20);
        if (covered && page && Date.now() - (Number(page.at) || 0) < 30 * 60 * 1000) continue;   // 半小时内刚拉过，不重复
        if (out.tried) await sleep(1500);
        out.tried += 1;
        const res = await this.apiDouyinFolderItems(wv, key, 0, 20).catch(() => null);
        if (!res || !res.ok) {
          out.failed += 1;
          apiFails += 1;
          if (res && res.blocked) { out.blocked = true; break; }
          if (apiFails >= 2) {   // 直连连挂两次 → 10 分钟短路，用户开夹不再白等签名器
            this._favApiDownUntil = Date.now() + 10 * 60 * 1000;
            break;
          }
          continue;
        }
        apiFails = 0;
        const list = (res.items || []).filter((it) => it && it.id).slice(0, 40);
        if (!list.length) continue;
        await this.putFavCache({
          source: key,
          page: { items: list, cursor: Math.min(Number(res.cursor) || 0, list.length), hasMore: !!res.hasMore, total: Number(res.total) || total, at: Date.now() },
        });
        out.done += 1;
      }
      this.writeFavFolderProbe({ tag: "prefetch-done", at: new Date().toISOString(), ...out, max: maxN }).catch(() => {});
      return { ok: true, ...out };
    } catch (e) {
      return { ok: false, err: String((e && e.message) || e).slice(0, 300) };
    } finally {
      this._favPrefetchBusy = false;
    }
  }

  /* ---------- 收藏卡片封面：本地缓存 ---------- */
  /** 缓存目录（库内相对路径）；绝对路径/../ 一律退回 .vns（<img> 打不开库外文件） */
  cacheDirPath() {
    let d = String(this.settings.favCacheDir == null ? ".vns" : this.settings.favCacheDir).trim();
    d = d.replace(/\\/g, "/").replace(/^\.\//, "").replace(/\/+$/, "");
    if (!d) return ".vns";
    if (/^[A-Za-z]:/.test(d) || d.startsWith("/") || d.split("/").includes("..")) return ".vns";
    try { return normalizePath(d); } catch (e) { return ".vns"; }
  }
  coverDirPath() { return normalizePath(this.cacheDirPath() + "/covers"); }
  coverIndexPath() { return normalizePath(this.cacheDirPath() + "/cover-index.json"); }

  async loadCoverIndex() {
    if (this._coverIndex) return this._coverIndex;
    try {
      const ad = this.app.vault.adapter;
      const p = this.coverIndexPath();
      if (!(await ad.exists(p))) { this._coverIndex = { v: 1, map: {} }; return this._coverIndex; }
      const j = JSON.parse((await ad.read(p)) || "{}");
      this._coverIndex = { v: 1, map: (j && j.map && typeof j.map === "object") ? j.map : {} };
    } catch (e) { this._coverIndex = { v: 1, map: {} }; }
    return this._coverIndex;
  }

  async saveCoverIndex() {
    if (this._coverIdxSaving) return;
    this._coverIdxSaving = true;
    try {
      const ad = this.app.vault.adapter;
      await this.ensureCacheDir(this.coverDirPath());
      await ad.write(this.coverIndexPath(), JSON.stringify(this._coverIndex || { v: 1, map: {} }));
    } catch (e) { /* ignore */ } finally { this._coverIdxSaving = false; }
  }

  async ensureCacheDir(p) {
    const ad = this.app.vault.adapter;
    const parts = normalizePath(p).split("/").filter(Boolean);
    let cur = "";
    for (const seg of parts) {
      cur = cur ? cur + "/" + seg : seg;
      if (!(await ad.exists(cur))) { try { await ad.mkdir(cur); } catch (e) { /* 并发已建 */ } }
    }
  }

  /** 同步取本地封面路径；索引没加载/没命中返回空（调用方回退远程 URL） */
  coverLocalPath(id) {
    const key = String(id || "");
    if (!key) return "";
    const idx = this._coverIndex;
    const rec = idx && idx.map ? idx.map[key] : null;
    return rec && rec.p ? rec.p : "";
  }

  coverUrls(item) {
    const out = [];
    const push = (u) => { u = String(u || ""); if (u && !out.includes(u)) out.push(u); };
    push(item && item.cover);
    const imgs = (item && item.imgs) || [];
    if (Array.isArray(imgs)) for (const u of imgs.slice(0, 3)) push(u);
    return out.slice(0, 3);
  }

  sniffImageExt(buf) {
    const b = buf || new Uint8Array(0);
    if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8) return "jpg";
    if (b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "png";
    if (b.length > 12 && b[0] === 0x52 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return "webp";
    if (b.length > 3 && b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) return "gif";
    return "jpg";
  }

  async downloadCover(item) {
    const id = String((item && item.id) || "");
    if (!id) return { ok: false, err: "no-id" };
    const urls = this.coverUrls(item);
    if (!urls.length) return { ok: false, err: "no-url" };
    let bytes = null;
    for (const u of urls) {
      try {
        const res = await requestUrl({
          url: u, method: "GET", throw: false,
          headers: {
            "Referer": "https://www.douyin.com/",
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
          }
        });
        if (!res || res.status !== 200 || !res.arrayBuffer) continue;
        const buf = new Uint8Array(res.arrayBuffer);
        if (buf.length < 800) continue;
        bytes = buf;
        break;
      } catch (e) { continue; }
    }
    if (!bytes) return { ok: false, err: "fetch-failed" };
    const rel = normalizePath(this.coverDirPath() + "/" + id + "." + this.sniffImageExt(bytes));
    try {
      await this.ensureCacheDir(this.coverDirPath());
      await this.app.vault.adapter.writeBinary(rel, bytes.buffer);
    } catch (e) {
      return { ok: false, err: "write-failed: " + String((e && e.message) || e).slice(0, 120) };
    }
    const idx = await this.loadCoverIndex();
    idx.map[id] = { p: rel, at: Date.now() };
    clearTimeout(this._coverIdxT);
    this._coverIdxT = setTimeout(() => { this.saveCoverIndex().catch(() => {}); }, 1500);
    return { ok: true, path: rel, bytes: bytes.length };
  }

  /** 后台把卡片封面落地（并发 2、每次最多 90 条、只补缺失或超 7 天的） */
  async prefetchCovers(items) {
    if (this.settings.favCoverCache === false) return { ok: true, skipped: "off" };
    const list = Array.isArray(items) ? items.filter((it) => it && it.id) : [];
    if (!list.length) return { ok: true, skipped: "empty" };
    if (this._coverBusy) return { ok: true, skipped: "busy" };
    this._coverBusy = true;
    const out = { tried: 0, done: 0, failed: 0, skipped: 0 };
    try {
      const idx = await this.loadCoverIndex();
      const fresh = 7 * 24 * 3600 * 1000;
      const queue = [];
      for (const it of list.slice(0, 90)) {
        const rec = idx.map[String(it.id)];
        if (rec && rec.p && Date.now() - (Number(rec.at) || 0) < fresh) { out.skipped += 1; continue; }
        if (!this.coverUrls(it).length) { out.skipped += 1; continue; }
        queue.push(it);
      }
      if (!queue.length) return { ok: true, ...out };
      let cur = 0;
      const worker = async () => {
        while (cur < queue.length) {
          const it = queue[cur++];
          out.tried += 1;
          const r = await this.downloadCover(it).catch(() => ({ ok: false }));
          if (r && r.ok) {
            out.done += 1;
            const img = this._coverImgs ? this._coverImgs.get(String(it.id)) : null;
            if (img && img.isConnected && r.path) {
              try { img.src = this.app.vault.adapter.getResourcePath(r.path); } catch (e) { /* ignore */ }
            }
          } else { out.failed += 1; }
          await new Promise((r2) => setTimeout(r2, 120));
        }
      };
      await Promise.all([worker(), worker()]);
      await this.evictCovers(600).catch(() => {});
      return { ok: true, ...out };
    } catch (e) {
      return { ok: false, err: String((e && e.message) || e).slice(0, 200) };
    } finally { this._coverBusy = false; }
  }

  /** 封面数量超上限：删最旧的（索引同步清） */
  async evictCovers(maxN) {
    const idx = await this.loadCoverIndex();
    const keys = Object.keys(idx.map || {});
    if (keys.length <= maxN) return;
    keys.sort((a, b) => (Number(idx.map[a].at) || 0) - (Number(idx.map[b].at) || 0));
    const drop = keys.slice(0, keys.length - maxN);
    const ad = this.app.vault.adapter;
    for (const k of drop) {
      const rec = idx.map[k];
      try { if (rec && rec.p && (await ad.exists(rec.p))) await ad.remove(rec.p); } catch (e) { /* ignore */ }
      delete idx.map[k];
    }
    await this.saveCoverIndex();
  }
  /* ---------- 抖音收藏：常驻隐藏 webview（关掉窗口也不重连） ---------- */
  getFavHost() {
    let host = this._favHost;
    if (host && host.isConnected) return host;
    host = document.createElement("div");
    host.className = "vns-fav-wv-host";
    // 必须真正渲染（display:none 会让抖音页面不加载），所以挪到屏幕外
    host.style.cssText = "position:fixed;left:-12000px;top:0;width:1100px;height:760px;opacity:0;pointer-events:none;z-index:-1;overflow:hidden;";
    document.body.appendChild(host);
    this._favHost = host;
    return host;
  }

  /** 复用常驻的两个抖音 webview：wv=全部收藏，fwv=收藏夹分类页 */
  getFavWebviews() {
    const host = this.getFavHost();
    const mk = (src) => {
      const wv = document.createElement("webview");
      wv.setAttribute("partition", DOUYIN_PARTITION);
      wv.setAttribute("src", src);
      wv.setAttribute("webpreferences", "backgroundThrottling=false");
      wv.style.cssText = "width:1100px;height:700px;";
      host.appendChild(wv);
      return wv;
    };
    if (!this._favWv || !this._favWv.isConnected) {
      this._favWv = mk("https://www.douyin.com/user/self?showTab=favorite_collection");
      this._favSignerOk = false;
    }
    if (!this._favFwv || !this._favFwv.isConnected) {
      // 注意：不要直接开 showSubTab=favorite_folder —— 抖音对直接深链常返回「验证码中间页」，
      // 那样这个 webview 永远等不到可用页面，收藏夹分类就一直读不到。
      // 统一先开普通收藏页，再由 loadDouyinFolders 自己点「收藏夹」tab。
      this._favFwv = mk("https://www.douyin.com/user/self?showTab=favorite_collection");
      this._favFwvOk = false;
    }
    return { wv: this._favWv, fwv: this._favFwv, host };
  }

  /** 预热：插件启动后悄悄把收藏页挂起来并读一次缓存，之后打开窗口几乎瞬开 */
  warmFavWebviews() {
    if (this._favWarm) return;
    this._favWarm = true;
    this.loadFavCache().then((c) => { if (c && c.at) this._favCache = c; }).catch(() => {});
    const { wv, fwv } = this.getFavWebviews();
    this.waitFavSigner(wv, 60000).then((ok) => { this._favSignerOk = ok; }).catch(() => {});
    // 收藏夹页也一起预热（只等页面渲染，不要求 webSignUrl），这样打开选片窗不用再等
    this.waitDouyinPage(fwv, 60000).then((ok) => { if (ok) this._favFwvOk = true; }).catch(() => {});
  }

  openFavSync(opts) { new DouyinFavSyncModal(this.app, this, opts || {}).open(); }

  /** 打开插件设置并定位到某个分区（设置页「反馈」里的邮箱/登录跳转都用它） */
  openSettingsTo(sec) {
    const id = sec || "note";
    try {
      if (this.app.setting && typeof this.app.setting.open === "function") this.app.setting.open();
      const tab = this.app.setting && this.app.setting.openTabById ? this.app.setting.openTabById(this.manifest.id) : null;
      if (tab && typeof tab.setSection === "function") tab.setSection(id);
      else if (tab && typeof tab.display === "function") tab.display();
    } catch (e) {
      console.debug("[vns] 打开设置分区失败", e && e.message);
      new Notice("打开设置失败，请手动：设置 → 第三方插件 → Video Note Studio", 6000);
    }
  }

  /* ------------------------------------------------------------------
     B站收藏夹：和抖音收藏并列的第二来源
     - 只读公开 API（x/v3/fav/...），登录 Cookie 复用「B站登录」那一份
     - 播放走同一个 mountNativePlayer（playVideoUrl），不另做播放器
     - 笔记走同一条 importLink 链路（B站有 CC 字幕就直接用字幕）
  ------------------------------------------------------------------ */

  biliFavRootDir() {
    const custom = normalizePath(String(this.settings.biliFavFolder || "").replace(/^\/+|\/+$/g, ""));
    if (custom) return custom;
    const base = normalizePath(String(this.settings.favFolder || "").replace(/^\/+|\/+$/g, ""));
    return base ? normalizePath(`${base}/B站收藏`) : "B站收藏";
  }

  biliFavIndexPath() { return ".vns/bili-fav-index.json"; }

  async biliFavIndex() {
    if (this._biliIdx) return this._biliIdx;
    const out = {};
    try {
      const adapter = this.app.vault.adapter;
      if (await adapter.exists(this.biliFavIndexPath())) {
        const raw = await adapter.read(this.biliFavIndexPath());
        const data = JSON.parse(raw || "{}");
        if (data && typeof data === "object") for (const k of Object.keys(data)) out[k] = data[k];
      }
    } catch (e) { /* 索引坏了不影响主流程 */ }
    this._biliIdx = out;
    return out;
  }

  async saveBiliFavIndex(index) {
    this._biliIdx = index || {};
    try {
      const adapter = this.app.vault.adapter;
      const dir = ".vns";
      if (!(await adapter.exists(dir))) await adapter.mkdir(dir);
      await writeTextAtomic(adapter, this.biliFavIndexPath(), JSON.stringify(this._biliIdx));
    } catch (e) { console.debug("[vns] 写 B站 收藏索引失败", e && e.message); }
  }

  biliFavMid() {
    const u = this.settings.biliUser || {};
    const c = this.settings.biliCookies || {};
    return String(u.mid || c.DedeUserID || "");
  }

  biliFavReady() {
    const c = this.settings.biliCookies || {};
    return !!(this.biliFavMid() && c.SESSDATA);
  }

  biliFavErr(j) {
    const code = Number((j && j.code) || 0);
    const msg = String((j && (j.message || j.msg)) || "");
    if (code === -101) return new Error("B站没登录（或 Cookie 过期）：设置 → 播放与阅读 → B站 登录一下");
    if (code === -403) return new Error(`B站拒绝了这次请求（${code} ${msg}）：可能是「隐私设置」不让别人看，或登录已过期`);
    if (code === -352 || code === -412) return new Error(`B站风控拦了一下（${code}）：等半分钟再试，或先在浏览器里打开一次 B站`);
    if (code === -404) return new Error(`打不开这个收藏夹（${code} ${msg}）`);
    return new Error(`B站接口返回 ${code || "?"} ${msg}`);
  }

  async biliFavApi(url) {
    const j = await this.requestJson(url, this.biliHeaders());
    if (!j || Number(j.code) !== 0) throw this.biliFavErr(j);
    return j.data || {};
  }

  /** 收藏夹列表（5 分钟内复用，避免每次开窗都打接口） */
  async biliFavFolders(force) {
    if (!this.biliFavReady()) throw new Error("还没登录 B站：设置 → 播放与阅读 → B站 登录一下");
    const now = Date.now();
    if (!force && this._biliFolders && now - Number(this._biliFoldersAt || 0) < 5 * 60 * 1000) return this._biliFolders;
    const mid = encodeURIComponent(this.biliFavMid());
    const data = await this.biliFavApi(`https://api.bilibili.com/x/v3/fav/folder/created/list-all?up_mid=${mid}&web_location=333.1387`);
    const list = (Array.isArray(data.list) ? data.list : []).map((f) => ({
      id: String(f.id || ""),
      title: String(f.title || "未命名收藏夹"),
      count: Number(f.media_count || 0),
      attr: Number(f.attr || 0),
      cover: String(f.cover || "").replace(/^http:/, "https:"),
    })).filter((f) => f.id);
    // 「默认收藏夹」排最前，其余按条目数降序
    list.sort((a, b) => {
      const ad = /默认收藏夹/.test(a.title) ? 0 : 1;
      const bd = /默认收藏夹/.test(b.title) ? 0 : 1;
      if (ad !== bd) return ad - bd;
      return b.count - a.count;
    });
    this._biliFolders = list;
    this._biliFoldersAt = now;
    return list;
  }

  /** 单个收藏夹的一页（最多 20 条） */
  async biliFavPage(mediaId, pn, ps) {
    if (!this.biliFavReady()) throw new Error("还没登录 B站：设置 → 播放与阅读 → B站 登录一下");
    const id = encodeURIComponent(String(mediaId || ""));
    if (!id) throw new Error("没有收藏夹 id");
    const page = Math.max(1, parseInt(pn, 10) || 1);
    const size = Math.max(1, Math.min(20, parseInt(ps, 10) || 20));
    const data = await this.biliFavApi(`https://api.bilibili.com/x/v3/fav/resource/list?media_id=${id}&pn=${page}&ps=${size}&keyword=&order=mtime&type=0&tid=0&platform=web`);
    const raw = Array.isArray(data.medias) ? data.medias : [];
    const items = raw.map((m) => {
      const attr = Number(m.attr || 0);
      const bvid = String(m.bvid || m.bv_id || "");
      const type = Number(m.type || 0);
      const cnt = m.cnt_info || {};
      return {
        bvid,
        aid: String(m.id || ""),
        type,
        title: String(m.title || "（无标题）"),
        up: String((m.upper && m.upper.name) || ""),
        cover: String(m.cover || "").replace(/^http:/, "https:"),
        dur: Number(m.duration || 0),
        pubtime: Number(m.pubtime || m.fav_time || 0),
        play: Number(cnt.play || 0),
        playText: String(cnt.view_text_1 || ""),
        collect: Number(cnt.collect || 0),
        page: Number(m.page || 1),
        // attr bit0 = 失效（已删除/已私密）
        invalid: (attr & 1) === 1 || (!bvid && type !== 12),
        audio: type === 12,
        url: bvid ? `https://www.bilibili.com/video/${bvid}` : String(m.link || ""),
      };
    });
    return {
      items,
      hasMore: !!data.has_more,
      total: Number((data.info && data.info.media_count) || 0),
      folderTitle: String((data.info && data.info.title) || ""),
    };
  }

  async biliFavNote(item, folderTitle) {
    if (!item || !item.url) throw new Error("这条收藏没有可用的视频链接");
    const folder = normalizePath(`${this.biliFavRootDir()}/${this.favCategoryDir(folderTitle || "未分类")}`);
    const file = await this.importLink(item.url, { folder, from: "bili-fav" });
    if (file && item.bvid) {
      const idx = await this.biliFavIndex();
      idx[item.bvid] = { p: file.path, at: Date.now(), title: item.title };
      const keys = Object.keys(idx);
      if (keys.length > 4000) {
        keys.sort((a, b) => Number(idx[a].at || 0) - Number(idx[b].at || 0))
          .slice(0, keys.length - 4000)
          .forEach((k) => { delete idx[k]; });
      }
      await this.saveBiliFavIndex(idx);
    }
    return file;
  }

  /** 打开 B站收藏夹窗口（选片 / 播放 / 生成笔记） */
  /** 统一「我的收藏」入口：弹窗顶部切换 抖音/B站 平台，复用两套选片界面 */
  openFavHub(platform) {
    this.recordHabit("open-fav-hub");
    const modal = new FavHubModal(this.app, this, platform || this._favHubPlatform || "douyin");
    this._favHubModal = modal;
    modal.open();
    return modal;
  }

  openBiliFav(opts) {
    if (this._biliFavModal) { try { this._biliFavModal.close(); } catch (e) { /* ignore */ } }
    const modal = new BiliFavModal(this.app, this, opts || {});
    this._biliFavModal = modal;
    modal.open();
    return modal;
  }


  /** 打开「抖音收藏」卡片墙：自己挑片生成笔记 */
  async openFavGallery() {
    this.warmFavWebviews();
    if (this._galleryModal) { try { this._galleryModal.close(); } catch (e) { /* ignore */ } }
    const modal = new DouyinFavGalleryModal(this.app, this);
    this._galleryModal = modal;
    modal.open();
    return modal;
  }

  /** 自测：打开选片界面，等列表就绪后点开第 N 条（应同时出现笔记 + 播放器） */
  async runFavOpenSelftest(idx) {
    const out = { at: new Date().toISOString(), codeVersion: "favopen-test-1" };
    const modal = await this.openFavGallery();
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    for (let i = 0; i < 30; i += 1) {
      await wait(1000);
      if (modal.items && modal.items.length) break;
    }
    out.items = modal.items.length;
    for (let i = 0; i < 40; i += 1) {
      await wait(1000);
      if (modal.folders && modal.folders.length) break;
    }
    out.folders = (modal.folders || []).length;
    out.folderNames = (modal.folders || []).slice(0, 5).map((f) => `${f.name}:${f.total}`);
    out.selOptions = modal.folderSel ? modal.folderSel.options.length : -1;
    const n = typeof idx === "number" && idx >= 0 ? idx : 0;
    const item = modal.items[n];
    out.picked = item ? { id: item.id, author: item.author, type: item.type } : null;
    if (item) {
      try { await modal.openItem(item); out.opened = true; } catch (e) { out.openErr = String(e.message || e); }
      await wait(4000);
      const leaf = this.app.workspace.getLeavesOfType(VIEW_TYPE_PLAYER)[0];
      out.playerOpen = !!leaf;
      out.activeNote = (this.app.workspace.getActiveFile() || {}).path || "";
      if (leaf && leaf.view) {
        out.ctlExists = !!leaf.view.containerEl.querySelector(".vns-wv-ctl");
        out.hasWv = !!leaf.view.containerEl.querySelector("webview");
      }
    }
    try {
      writeTmpJson("vns-favopen-test.json", out);
    } catch (e) { /* ignore */ }
  }

  /** 常驻定时同步：设置分钟数 > 0 时，按间隔自动跑（每分钟检查一次） */
  maybeTimerSync() {
    const min = Number(this.settings.favEveryMin) || 0;
    if (min <= 0 || this._favSyncing) return;
    const last = Number(this.settings.favLastSync) || 0;
    if (Date.now() - last < min * 60 * 1000) return;
    this._favSyncing = true;
    try { this.openFavSync(); } catch (e) { this._favSyncing = false; }
  }

  /** 启动时按需自动同步一次（默认关闭；距上次超过 12 小时才跑） */
  maybeAutoSyncFavorites() {
    if (!this.settings.favAutoSync) return;
    const last = Number(this.settings.favLastSync) || 0;
    if (Date.now() - last < 12 * 3600 * 1000) return;
    setTimeout(() => {
      try { this.openFavSync(); } catch (e) { console.debug("[vns] 自动同步收藏失败", e.message); }
    }, 8000);
  }

  /** 页面是否真的渲染出来了（不是验证码页、正文有内容） */
  async waitDouyinPage(wv, timeoutMs) {
    const deadline = Date.now() + (timeoutMs || 30000);
    while (Date.now() < deadline) {
      try {
        const raw = await wv.executeJavaScript(`(function(){
  var t = document.title || '';
  var b = document.body ? document.body.innerText.length : 0;
  var cap = /验证码|captcha/i.test(t) || !!document.querySelector('#captcha_container,.captcha_verify_container,.captcha-verify-container');
  return JSON.stringify({ t: t, b: b, cap: cap });
})()`, true);
        const j = JSON.parse(String(raw || "{}"));
        if (!j.cap && j.b > 150) return true;
      } catch (e) { /* 页面还没就绪 */ }
      await new Promise((r) => setTimeout(r, 1000));
    }
    return false;
  }

  /** 把抖音收藏页/收藏夹页的真实状态写进 .vns/fav-folder-probe.json（排查用） */
  async probeDouyinFolders(wv, tag) {
    if (!wv) return null;
    let st = null;
    try {
      const raw = await wv.executeJavaScript(`(function(){
  var out = {};
  try {
    out.href = location.href;
    out.title = document.title;
    out.hasUse = typeof (window.use && window.use('webSignUrl')) === 'function';
    out.captcha = /验证码|captcha/i.test(out.title) || !!document.querySelector('#captcha_container,.captcha_verify_container,.captcha-verify-container');
    var txt = document.body ? document.body.innerText : '';
    out.bodyLen = txt.length;
    out.sample = txt.replace(/\\s+/g, ' ').slice(0, 700);
    out.dfe = Array.from(new Set(Array.prototype.map.call(document.querySelectorAll('[data-e2e]'), function(e){ return e.getAttribute('data-e2e'); }))).slice(0, 60);
    var shorts = [];
    Array.prototype.forEach.call(document.querySelectorAll('span,div,a,li,p'), function(e){
      if (e.children && e.children.length) return;
      var t = (e.textContent || '').trim();
      if (t && t.length <= 8 && /收藏|合集|夹/.test(t)) shorts.push(t);
    });
    out.shortTexts = Array.from(new Set(shorts)).slice(0, 30);
    var tabs = [];
    Array.prototype.forEach.call(document.querySelectorAll('[role="tab"],[data-e2e*="favorite"],[data-e2e*="collect"]'), function(e){
      var t = (e.textContent || '').trim().slice(0, 24);
      if (t) tabs.push(t);
    });
    out.tabs = Array.from(new Set(tabs)).slice(0, 20);
    var res = [];
    try {
      performance.getEntriesByType('resource').forEach(function(r){
        var u = r.name || '';
        if (/collect|favor|folder/i.test(u) && /\\/aweme\\/|api|web\\//i.test(u)) res.push(u.slice(0, 300));
      });
    } catch (e2) {}
    out.res = Array.from(new Set(res)).slice(-25);
    out.li = document.querySelectorAll('li').length;
    out.cookieNames = (document.cookie || '').split('; ').map(function(x){ return x.split('=')[0]; }).filter(Boolean).slice(0, 40);
  } catch (e) { out.err = String((e && e.message) || e); }
  return JSON.stringify(out);
})()`, true);
      st = JSON.parse(String(raw || "{}"));
    } catch (e) {
      st = { err: String((e && e.message) || e) };
    }
    await this.writeFavFolderProbe({ tag, at: new Date().toISOString(), state: st }).catch(() => {});
    return st;
  }

  /** 追加写诊断（保留最近 6 次，方便一次性回传） */
  /** PDF 渲染探针：每次翻页记一条，出问题时可以直接看数据而不是猜 */
  async writePdfProbe(entry) {
    const path = ".vns/pdf-probe.json";
    let hist = [];
    try {
      const txt = await this.app.vault.adapter.read(path);
      const j = JSON.parse(txt);
      if (j && Array.isArray(j.history)) hist = j.history;
    } catch (e) { /* 首次写 */ }
    hist.push(entry);
    if (hist.length > 30) hist = hist.slice(-30);
    try { await this.app.vault.adapter.mkdir(".vns"); } catch (e) { /* 已存在 */ }
    await this.app.vault.adapter.write(path, JSON.stringify({ version: this.manifest.version, history: hist }, null, 2));
  }

  async writeFavFolderProbe(entry) {
    const path = ".vns/fav-folder-probe.json";
    let hist = [];
    try {
      const txt = await this.app.vault.adapter.read(path);
      const j = JSON.parse(txt);
      if (j && Array.isArray(j.history)) hist = j.history;
    } catch (e) { /* 首次写 */ }
    hist.push(entry);
    if (hist.length > 40) hist = hist.slice(-40);
    try { await this.app.vault.adapter.mkdir(".vns"); } catch (e) { /* 已存在 */ }
    await this.app.vault.adapter.write(path, JSON.stringify({ version: this.manifest.version, history: hist }, null, 2));
  }

  /** 等页面里的 window.use('webSignUrl') 可用（抖音内部出签接口） */
  async waitFavSigner(wv, timeoutMs) {
    const deadline = Date.now() + (timeoutMs || 45000);
    while (Date.now() < deadline) {
      try {
        const ok = await wv.executeJavaScript("typeof (window.use && window.use('webSignUrl')) === 'function'", true);
        if (ok) return true;
      } catch (e) { /* 页面还没就绪 */ }
      await new Promise((r) => setTimeout(r, 1000));
    }
    return false;
  }

  /** 在收藏页上下文里出一页签名请求（webSignUrl + listcollection） */
  async fetchDouyinFavPage(wv, cursor, count) {
    const n = Math.max(1, Math.min(20, parseInt(count, 10) || 20));
    const c = Math.max(0, parseInt(cursor, 10) || 0);
    const script = `(async () => {
  const out = { ok: false };
  try {
    const fn = window.use && window.use('webSignUrl');
    if (typeof fn !== 'function') { out.err = 'webSignUrl 不可用（页面可能没登录或未加载完）'; return JSON.stringify(out); }
    let webid = '';
    try { const s = JSON.parse(localStorage.getItem('SysInfo') || '{}'); if (s && s.webid) webid = String(s.webid); } catch (e) {}
    if (!webid) { try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k && k.indexOf('__tea_cache_tokens_') === 0) { const v = JSON.parse(localStorage.getItem(k) || '{}'); if (v && v.user_unique_id) { webid = String(v.user_unique_id); break; } } } } catch (e) {} }
    const ck = (document.cookie || '').split('; ');
    const uifid = ((ck.filter((x) => x.indexOf('UIFID=') === 0)[0] || '').slice(6));
    const p = {
      device_platform: 'webapp', aid: '6383', channel: 'channel_pc_web',
      publish_video_strategy_type: '2', pc_client_type: '1', pc_libra_divert: 'Windows',
      update_version_code: '170400', support_h265: '1', support_dash: '1',
      version_code: '170400', version_name: '17.4.0', cookie_enabled: 'true',
      screen_width: String(window.screen.width), screen_height: String(window.screen.height),
      browser_language: navigator.language || 'zh-CN', browser_platform: navigator.platform || 'Win32',
      browser_name: 'Chrome', browser_version: '131.0.0.0', browser_online: String(navigator.onLine),
      engine_name: 'Blink', engine_version: '131.0.0.0', os_name: 'Windows', os_version: '10',
      cpu_core_num: String(navigator.hardwareConcurrency || 8), device_memory: String(navigator.deviceMemory || 8),
      platform: 'PC', downlink: '10', effective_type: '4g', round_trip_time: '200'
    };
    if (webid) p.webid = webid;
    if (uifid) p.uifid = uifid;
    const qs = Object.keys(p).map((k) => encodeURIComponent(k) + '=' + encodeURIComponent(p[k])).join('&');
    const base = 'https://www.douyin.com/aweme/v1/web/aweme/listcollection?' + qs;
    let url = base;
    try { const o = await fn(base); url = (o && o.url) || base; } catch (e) { out.signErr = String((e && e.message) || e); }
    const r = await fetch(url, { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8', 'x-secsdk-csrf-token': 'DOWNGRADE' }, body: 'count=${n}&cursor=${c}' });
    const t = await r.text();
    out.status = r.status;
    if (r.status === 403 || String(t).trim() === 'blocked') { out.blocked = true; return JSON.stringify(out); }
    let j = null;
    try { j = JSON.parse(t); } catch (e) { out.err = '返回不是 JSON（status ' + r.status + '）：' + String(t).slice(0, 120); return JSON.stringify(out); }
    const list = j.aweme_list || [];
    out.hasMore = !!j.has_more;
    out.cursor = Number(j.cursor || 0);
    out.total = j.total || 0;
    out.items = list.map((it) => {
      const v = it.video || {};
      const cover = (((v.cover || {}).url_list) || [])[0] || ((((v.origin_cover || {}).url_list) || [])[0]) || '';
      const playHi = (${PICK_PLAY_SRC})(v);
        const play = playHi;
      const imgs = (it.images || []).map((im) => (((im.url_list) || [])[0] || '')).filter(Boolean);
      const dur = Number(v.duration || 0);
      return {
        id: String(it.aweme_id || ''),
        desc: String(it.desc || ''),
        author: String(((it.author || {}).nickname) || ''),
        time: Number(it.create_time || 0),
        dur: Math.round(dur > 1000 ? dur / 1000 : dur),
        cover: cover,
        play: playHi,
        imgs: imgs,
        type: (imgs.length ? 'image' : 'video'),
        digg: Number(((it.statistics || {}).digg_count) || 0),
        comment: Number(((it.statistics || {}).comment_count) || 0),
        collect: Number(((it.statistics || {}).collect_count) || 0)
      };
    });
    out.ok = true;
  } catch (e) { out.err = String((e && e.message) || e); }
  return JSON.stringify(out);
})()`;
    let raw = "";
    try { raw = await wv.executeJavaScript(script, true); } catch (e) { return { ok: false, err: String((e && e.message) || e) }; }
    try { return JSON.parse(raw); } catch (e) { return { ok: false, err: `返回无法解析：${String(raw).slice(0, 120)}` }; }
  }


  /** 在抖音页面里装一个通用签名请求器（window.__vnsApi），收藏夹相关接口都走它 */
  async installDouyinApi(wv) {
    const js = `(async () => {
  const out = { ok: false };
  try {
    if (window.__vnsApi && window.__vnsApi.v === 5) { out.ok = true; out.installed = 'already'; out.sign = !!window.__vnsSignReady; return JSON.stringify(out); }
    // 签名器（webSignUrl）在页面刚打开时常常还没就绪：只在后台轮询，安装本身不再等它。
    // 精简参数模式（plain）压根不需要签名器，可以立刻发请求。
    if (!window.__vnsSignPoll) {
      window.__vnsSignPoll = (async function () {
        for (let i = 0; i < 120; i += 1) {
          if (typeof (window.use && window.use('webSignUrl')) === 'function') { window.__vnsSignReady = true; return; }
          await new Promise(function (r) { setTimeout(r, 500); });
        }
      })();
    }
    const plainBase = {
      device_platform: 'webapp', aid: '6383', channel: 'channel_pc_web',
      cookie_enabled: 'true', browser_language: navigator.language || 'zh-CN',
      browser_platform: 'Win32', browser_name: 'Chrome'
    };
    const base = {
      device_platform: 'webapp', aid: '6383', channel: 'channel_pc_web',
      publish_video_strategy_type: '2', pc_client_type: '1', pc_libra_divert: 'Windows',
      update_version_code: '170400', support_h265: '1', support_dash: '1',
      version_code: '170400', version_name: '17.4.0', cookie_enabled: 'true',
      screen_width: String((window.screen && window.screen.width) || 1920),
      screen_height: String((window.screen && window.screen.height) || 1080),
      browser_language: navigator.language || 'zh-CN', browser_platform: 'Win32',
      browser_name: 'Edge', browser_version: ((navigator.userAgent || '').match(/Edg\\/([\\d.]+)/) || [])[1] || '131.0.0.0',
      browser_online: 'true', engine_name: 'Blink', engine_version: '131.0.0.0',
      os_name: 'Windows', os_version: '10',
      cpu_core_num: String(navigator.hardwareConcurrency || 8),
      device_memory: String(navigator.deviceMemory || 8),
      platform: 'PC', downlink: '10', effective_type: '4g', round_trip_time: '50'
    };
    // 页面自己请求时带 msToken 等一串参数；我们照抄最近一次同路径真实请求的参数，只替换分页/夹 id，
    // 再重新签名——比手写 base 参数更接近真实请求（手写那套会被当异常流量回 HTML 壳）。
    const tplOf = function (pth) {
      const recs = (window.__vnsTap && window.__vnsTap.recs) || [];
      for (let i = recs.length - 1; i >= 0; i -= 1) {
        const u = String((recs[i] && recs[i].u) || '');
        if (!u || u.indexOf(pth) < 0) continue;
        const qi = u.indexOf('?');
        if (qi < 0) continue;
        const o = {};
        for (const kv of u.slice(qi + 1).split('&')) {
          const k = kv.split('=')[0];
          if (!k || k === 'a_bogus' || k === 'X-Bogus' || k === '_signature') continue;
          o[k] = kv.slice(k.length + 1);
        }
        if (o.msToken || o.collects_id || o.device_platform) return o;
      }
      return null;
    };
    window.__vnsApi = async function (path, extra) {
      const o = { ok: false };
      try {
        const pick = (extra && extra.__pick) || '';
        const plain = !!(extra && extra.__plain);
        o.plain = plain ? 1 : 0;
        let tpl = null;
        if (!plain) { try { tpl = tplOf(path); } catch (e) {} }
        const p = plain ? Object.assign({}, plainBase, extra || {}) : Object.assign({}, base, tpl || {}, extra || {});
        o.tpl = tpl ? 1 : 0;
        delete p.__pick;
        delete p.__plain;
        o.pcount = Object.keys(p).length;
        let webid = '';
        try { const s = JSON.parse(localStorage.getItem('SysInfo') || '{}'); if (s && s.webid) webid = String(s.webid); } catch (e) {}
        if (!webid) {
          try {
            for (let i = 0; i < localStorage.length; i++) {
              const k = localStorage.key(i);
              if (!k || k.indexOf('__tea_cache_tokens_') !== 0) continue;
              const v = JSON.parse(localStorage.getItem(k) || '{}');
              if (v && v.user_unique_id) { webid = String(v.user_unique_id); break; }
            }
          } catch (e) {}
        }
        if (!plain && webid) p.webid = webid;
        const ck = (document.cookie || '').split('; ');
        const uifid = ((ck.filter(function (x) { return x.indexOf('UIFID=') === 0; })[0] || '').slice(6));
        if (!plain && uifid) p.uifid = uifid;
        const qs = Object.keys(p).map(function (k) { return k + '=' + encodeURIComponent(p[k]); }).join('&');
        let url = 'https://www.douyin.com' + path + '?' + qs;
        if (plain) o.diag = 'plain';
        const fn = plain ? null : (window.use && window.use('webSignUrl'));
        if (!plain && typeof fn !== 'function') { o.err = 'webSignUrl 不可用（签名器还没就绪）'; return o; }
        if (typeof fn === 'function') {
          try {
            const sg = await fn(url);
            if (typeof sg === 'string' && sg) url = sg;
            else if (sg && typeof sg.url === 'string' && sg.url) url = sg.url;
            else o.signErr = 'sign-shape:' + JSON.stringify(sg && Object.keys(sg).slice(0, 5));
          } catch (e) { o.signErr = String((e && e.message) || e); }
        }
        const r = await fetch(url, plain ? { credentials: 'include' } : { credentials: 'include', headers: { 'x-secsdk-csrf-token': 'DOWNGRADE' } });
        const t = await r.text();
        o.status = r.status;
        o.hasMs = /[?&]msToken=/.test(url) ? 1 : 0;
        o.plen = url.length;
        if (!t) { o.err = 'empty-body' + (plain ? ',plain' : ''); return o; }
        let j = null;
        try { j = JSON.parse(t); } catch (e) { o.err = 'body(' + r.status + ',plain=' + (plain ? 1 : 0) + ',tpl=' + (o.tpl ? 1 : 0) + ',ms=' + (o.hasMs ? 1 : 0) + '):' + String(t).slice(0, 160); return o; }
        if (j && j.status_code && j.status_code !== 0) { o.err = 'code:' + j.status_code + ' ' + String(j.status_msg || '') + (plain ? ' [plain]' : ''); return o; }
        if (pick === 'folders') {
          o.folders = (j.collects_list || []).map(function (x) {
            return {
              id: String(x.collects_id_str || x.collects_id || ''),
              name: String(x.collects_name || ''),
              total: Number(x.total_number || x.aweme_count || 0) || 0
            };
          }).filter(function (x) { return x.id; });
        } else if (pick === 'ids') {
          o.ids = (j.aweme_list || []).map(function (x) { return String(x.aweme_id_str || x.aweme_id || ''); }).filter(Boolean);
        } else if (pick === 'items') {
          o.items = (j.aweme_list || []).map(function (it) {
            try {
              const v = it.video || {};
              const cover = (((v.cover || {}).url_list) || [])[0] || ((((v.origin_cover || {}).url_list) || [])[0]) || '';
              const playHi = (${PICK_PLAY_SRC})(v);
        const play = playHi;
              const imgs = (it.images || []).map(function (im) { return ((im.url_list) || [])[0] || ''; }).filter(function (x) { return !!x; });
              const dur = Number(v.duration || 0);
              const stat = it.statistics || {};
              return {
                id: String(it.aweme_id_str || it.aweme_id || ''),
                desc: String(it.desc || ''),
                author: String(((it.author || {}).nickname) || ''),
                time: Number(it.create_time || 0),
                dur: Math.round(dur > 1000 ? dur / 1000 : dur),
                cover: cover,
                play: playHi,
                imgs: imgs,
                type: imgs.length ? 'image' : 'video',
                digg: Number(stat.digg_count || 0),
                comment: Number(stat.comment_count || 0),
                collect: Number(stat.collect_count || 0)
              };
            } catch (e) { return null; }
          }).filter(Boolean);
        } else {
          o.json = j;
        }
        o.hasMore = !!(j.has_more || j.hasMore);
        o.cursor = Number(j.max_cursor || j.cursor || 0) || 0;
        o.total = Number(j.total || j.total_number || 0) || 0;
        o.ok = true;
      } catch (e) { o.err = String((e && e.message) || e); }
      return o;
    };
    window.__vnsApi.v = 5;
    out.ok = true;
    out.installed = 'installed';
    out.sign = !!window.__vnsSignReady;
  } catch (e) { out.err = String((e && e.message) || e); }
  return JSON.stringify(out);
})()`;
    let raw = "";
    try { raw = await wv.executeJavaScript(js, true); } catch (e) { return { ok: false, err: String((e && e.message) || e) }; }
    try { return JSON.parse(raw); } catch (e) { return { ok: false, err: String(raw).slice(0, 120) }; }
  }

  /** 调 __vnsApi：先试不带签名的精简参数，不行再退回签名路径；成败都记 probe，便于判断风控口味 */
  async callDouyinApi(wv, path, extra) {
    const plainOn = Number(this._favPlainDownUntil || 0) < Date.now();
    if (!plainOn) return this.rawCallDouyinApi(wv, path, extra);
    const r1 = await this.rawCallDouyinApi(wv, path, Object.assign({}, extra || {}, { __plain: true }));
    if (r1 && r1.ok) {
      const now = Date.now();
      if (!this._favPlainOkAt || now - this._favPlainOkAt > 600000) {
        this._favPlainOkAt = now;
        this.writeFavFolderProbe({ tag: "api-plain-ok", at: new Date().toISOString(), path: String(path).slice(0, 80), status: Number(r1.status) || 0, plen: Number(r1.pcount) || 0 }).catch(() => {});
      }
      return r1;
    }
    const e1 = String((r1 && r1.err) || "");
    const st = Number((r1 && r1.status) || 0);
    const shapeFail = st === 403 || st === 412 || /^body\(/.test(e1) || /^code:/.test(e1);
    if (shapeFail) {
      this._favPlainDownUntil = Date.now() + 15 * 60 * 1000;
      this.writeFavFolderProbe({ tag: "api-plain-down", at: new Date().toISOString(), path: String(path).slice(0, 80), status: st, err: e1.slice(0, 240) }).catch(() => {});
    }
    // 精简模式被拒后要退回签名路径：先把签名器等一会儿（最多 6 秒），
    // 否则退回那一刻签名器多半还没就绪，只会立刻报「签名器还没就绪」。
    if (shapeFail) {
      for (let i = 0; i < 12; i += 1) {
        const sd = await this.installDouyinApi(wv).catch(() => null);
        if (sd && sd.sign) break;
        await new Promise((r) => setTimeout(r, 500));
      }
    }
    const r2 = await this.rawCallDouyinApi(wv, path, extra);
    if (r2 && r2.ok) return r2;
    if (r2 && !r2.perr) r2.perr = "plain:" + e1.slice(0, 160);
    return r2;
  }

  /** 真正在页面里调 __vnsApi（extra.__plain 决定是否带签名） */
  async rawCallDouyinApi(wv, path, extra) {
    const js = "(async () => { try { const r = await window.__vnsApi(" + JSON.stringify(path) + ", " + JSON.stringify(extra || {}) + "); return JSON.stringify(r); } catch (e) { return JSON.stringify({ ok: false, err: String((e && e.message) || e) }); } })()";
    let raw = "";
    try { raw = await wv.executeJavaScript(js, true); } catch (e) { return { ok: false, err: String((e && e.message) || e) }; }
    try { return JSON.parse(raw); } catch (e) { return { ok: false, err: String(raw).slice(0, 120) }; }
  }

  /** 确保页面装好请求器：精简参数模式不需要签名器，装一次就够；否则等签名器就绪（最多 3 次 / 45 秒） */
  async ensureDouyinApi(wv, waitMs) {
    const plainOn = Number(this._favPlainDownUntil || 0) < Date.now();
    let last = null;
    if (plainOn) {
      last = await this.installDouyinApi(wv).catch((e) => ({ ok: false, err: String((e && e.message) || e) }));
      if (last && last.ok) return last;
    }
    const deadline = Date.now() + (waitMs || 45000);
    let tries = 0;
    while (tries === 0 || Date.now() < deadline) {
      tries += 1;
      last = await this.installDouyinApi(wv).catch((e) => ({ ok: false, err: String((e && e.message) || e) }));
      if (last && last.ok && (last.sign || plainOn)) return last;
      if (tries >= 3) break;
      await new Promise((r) => setTimeout(r, 1500));
    }
    return last || { ok: false, err: "请求器不可用" };
  }

  /** 收藏夹列表（接口 /aweme/v1/web/collects/list/，不再点页面猜 React 节点） */
  async apiDouyinFolders(wv) {
    const inst = await this.ensureDouyinApi(wv);
    if (!inst || !inst.ok) {
      const e1 = (inst && inst.err) || "签名器不可用";
      this.writeFavFolderProbe({ tag: "api-install-fail", at: new Date().toISOString(), err: String(e1).slice(0, 300) }).catch(() => {});
      return { ok: false, err: e1 };
    }
    const folders = [];
    let cursor = 0;
    for (let page = 0; page < 8; page += 1) {
      const res = await this.callDouyinApi(wv, "/aweme/v1/web/collects/list/", { cursor: String(cursor), count: "50", __pick: "folders" });
      if (!res || !res.ok) {
        const e2 = (res && (res.err || res.status)) || "请求失败";
        this.writeFavFolderProbe({ tag: "api-folders-fail", at: new Date().toISOString(), err: String(e2).slice(0, 300), cursor, got: folders.length, status: (res && res.status) || 0, tpl: (res && res.tpl) || 0, hasMs: (res && res.hasMs) || 0, plen: (res && res.plen) || 0 }).catch(() => {});
        return { ok: false, err: e2, blocked: res && res.status === 403 };
      }
      for (const f of res.folders || []) if (f.id && !folders.some((x) => x.id === f.id)) folders.push(f);
      const next = Number(res.cursor || 0);
      if (!res.hasMore || !next || next === cursor) break;
      cursor = next;
    }
    return { ok: true, folders };
  }

  /** 某个收藏夹的一页视频 id（接口 /aweme/v1/web/collects/video/list/?collects_id=...） */
  async apiDouyinFolderPage(wv, folderId, cursor, count) {
    const inst = await this.ensureDouyinApi(wv);
    if (!inst || !inst.ok) return { ok: false, err: (inst && inst.err) || "签名器不可用" };
    const c = Math.max(0, parseInt(cursor, 10) || 0);
    const n = Math.max(1, Math.min(50, parseInt(count, 10) || 20));
    const res = await this.callDouyinApi(wv, "/aweme/v1/web/collects/video/list/", {
      collects_id: String(folderId), cursor: String(c), count: String(n), __pick: "ids",
    });
    if (res && res.ok && Array.isArray(res.ids)) {
      return { ok: true, ids: res.ids, hasMore: !!res.hasMore, cursor: Number(res.cursor || 0) };
    }
    const e3 = (res && (res.err || res.status)) || "请求失败";
    this.writeFavFolderProbe({ tag: "api-folder-page-fail", at: new Date().toISOString(), folderId: String(folderId), cursor: c, err: String(e3).slice(0, 300), status: (res && res.status) || 0, tpl: (res && res.tpl) || 0, hasMs: (res && res.hasMs) || 0 }).catch(() => {});
    return { ok: false, err: e3, blocked: res && res.status === 403 };
  }

  /** 某个收藏夹的一页完整条目（同 /collects/video/list/ 接口，直接映射 aweme_list 全量字段，供画廊卡片用） */
  async apiDouyinFolderItems(wv, folderId, cursor, count) {
    const inst = await this.ensureDouyinApi(wv);
    if (!inst || !inst.ok) return { ok: false, err: (inst && inst.err) || "签名器不可用" };
    const c = Math.max(0, parseInt(cursor, 10) || 0);
    const n = Math.max(1, Math.min(20, parseInt(count, 10) || 20));
    const res = await this.callDouyinApi(wv, "/aweme/v1/web/collects/video/list/", {
      collects_id: String(folderId), cursor: String(c), count: String(n), __pick: "items",
    });
    if (res && res.ok && Array.isArray(res.items)) {
      return {
        ok: true, items: res.items, hasMore: !!res.hasMore,
        cursor: Number(res.cursor || 0), total: Number(res.total || 0),
      };
    }
    const e4 = (res && (res.err || res.status)) || "请求失败";
    this.writeFavFolderProbe({ tag: "api-folder-items-fail", at: new Date().toISOString(), folderId: String(folderId), cursor: c, err: String(e4).slice(0, 300), status: (res && res.status) || 0, tpl: (res && res.tpl) || 0, hasMs: (res && res.hasMs) || 0 }).catch(() => {});
    return { ok: false, err: e4, blocked: !!(res && res.status === 403) };
  }

  /**
   * 建「视频 → 收藏夹」归属表（接口方式，比点页面稳得多）。
   * 结果写 .vns/fav-folder-map.json；30 分钟内复用，不重复全量翻页。
   */
  async mapFavFolders(wv, ids, opts) {
    opts = opts || {};
    const map = await this.loadFavFolderMap();
    const want = (ids || []).map((x) => String(x || "")).filter(Boolean);
    if (want.length && want.every((id) => map[id])) return { ok: true, map, cached: true };
    if (this.settings.favGuessFolder === false) return { ok: true, map, skipped: "off" };
    const fresh = this._favMapAt && Date.now() - this._favMapAt < 30 * 60 * 1000;
    if (fresh && !opts.force) return { ok: true, map, cached: true };
    if (this._favMapBusy) {
      for (let i = 0; i < 90 && this._favMapBusy; i += 1) await new Promise((r) => setTimeout(r, 1000));
      return { ok: true, map, waited: true };
    }
    this._favMapBusy = true;
    try {
      const list = await this.apiDouyinFolders(wv);
      if (!list.ok || !list.folders.length) {
        await this.writeFavFolderProbe({
          tag: "map-folders-api-failed", at: new Date().toISOString(),
          err: list.err || "", blocked: !!list.blocked, folders: (list.folders || []).length,
        }).catch(() => {});
        return { ok: false, map, err: list.err || "没有读到收藏夹", blocked: !!list.blocked };
      }
      this._favFolders = list.folders;
      let pages = 0;
      for (const f of list.folders) {
        const fid = String(f.id || "");
        const fname = String(f.name || "");
        if (!fid || !fname) continue;
        let cursor = 0;
        for (let page = 0; page < 40; page += 1) {
          const res = await this.apiDouyinFolderPage(wv, fid, cursor, 20);
          pages += 1;
          if (!res.ok) break;
          for (const vid of res.ids) if (!map[vid]) map[vid] = fname;
          const next = Number(res.cursor || 0);
          if (!res.hasMore || !next || next === cursor) break;
          cursor = next;
        }
        await this.saveFavFolderMap();
        if (want.length && want.every((id) => map[id])) break;
      }
      this._favMapAt = Date.now();
      await this.writeFavFolderProbe({
        tag: "map-folders-ok", at: new Date().toISOString(),
        folders: list.folders.length, pages, known: Object.keys(map).length,
      }).catch(() => {});
      return { ok: true, map, pages, folders: list.folders };
    } catch (e) {
      return { ok: false, map, err: String((e && e.message) || e) };
    } finally {
      this._favMapBusy = false;
    }
  }

  /** 收藏条目标题：取文案首行（去掉 @ 和话题），没有就用作者+ID */
  favTitle(item) {
    const first = String(item.desc || "").split("\n").map((s) => s.trim()).filter(Boolean)[0] || "";
    let clean = first
      .replace(/#[^\s#]+/g, "")
      .replace(/@[^\s@]+/g, "")
      .replace(/\[[^\]]*R\]/g, "")
      .replace(/\s+/g, " ")
      .trim();
    // 取第一个句读之前，避免标题是半句话
    const m = clean.match(/^(.{6,40}?)[。！？!?，,｜|；;]/);
    if (m && m[1].trim().length >= 6) clean = m[1].trim();
    clean = clean.replace(/[。，、；：,;:]+$/, "").trim();
    if (clean.length > 36) {
      const head = clean.slice(0, 36);
      const sp = Math.max(head.lastIndexOf(" "), head.lastIndexOf("\u3000"));
      clean = sp >= 8 ? head.slice(0, sp) : head;
      clean = clean.replace(/[^\u4e00-\u9fa5A-Za-z0-9]+$/, "");
    }
    if (clean.length >= 4) return clean;
    const day = item.time ? new Date(item.time * 1000).toISOString().slice(0, 10) : "";
    return `${item.author || "抖音"}${day ? ` ${day}` : ""}`.trim();
  }

  favTags(item) {
    const found = String(item.desc || "").match(/#[^\s#]+/g) || [];
    const out = [];
    for (const raw of found) {
      const t = raw.slice(1).replace(/[^\p{L}\p{N}_-]/gu, "").slice(0, 20);
      if (t.length >= 2 && !out.includes(t)) out.push(t);
      if (out.length >= 8) break;
    }
    return out;
  }

  favNum(n) {
    const v = Number(n) || 0;
    if (v >= 100000000) return `${(v / 100000000).toFixed(1)}亿`;
    if (v >= 10000) return `${(v / 10000).toFixed(1)}万`;
    return String(v);
  }

  /** 下载远程二进制到 vault（已存在则跳过） */
  buildFavNote(item, extra) {
    const url = `https://www.douyin.com/video/${item.id}`;
    const fm = ["---",
      `douyin_id: "${item.id}"`,
      `source: "${url}"`,
      `author: "${String(item.author || "").replace(/"/g, "'")}"`,
      "tags:",
      "  - douyin"];
    for (const t of this.favTags(item)) fm.push(`  - ${t}`);
    fm.push("---", "");

    const body = [`# ${extra.title}`, ""];
    // 链接已放进属性区 source，正文不再重复；视频不再保存截图，图文帖保留原图
    if (item.type === "image" && item.imgs && item.imgs.length) {
      body.push(...item.imgs.slice(0, 9).map((u) => `![](${u})`), "");
    }

    // 深度笔记按 要点 → 关键概念 → 金句 排列，缺哪节就跳过
    // 概要不写进正文：它只进 .vns/panels 面板数据，在播放器下方显示
    const sec = splitSections(extra.summary || "");
    const sp = splitSummary(extra.summary || "");
    const outline = sec.get("章节", "大纲");
    const hasSummary = Boolean(sp.overview || sp.points || outline);
    // 时间戳只放播放器面板（固定行为，正文只留提炼文字）
    const fmtPts = (t) => this.plainPoints(t);
    if (outline) body.push("## 章节", "", fmtPts(outline), "");
    if (sp.points) body.push("## 要点", "", fmtPts(sp.points), "");
    const concept = sec.get("概念", "关键概念", "概念/术语");
    if (concept) body.push("## 关键概念", "", concept.trim(), "");
    const quote = sec.get("金句");
    if (quote) body.push("## 金句", "", quote.trim(), "");
    if (item.desc) body.push("## 文案", "", String(item.desc).trim().slice(0, 4000), "");

    if (extra.transcript && extra.transcript.length && this.settings.noteBodyTranscript === true) {
      // 没有概要/要点时不折叠，保证正文能看出讲了什么
      body.push(`> [!quote]${hasSummary ? "-" : ""} 视频逐字稿（${extra.transcript.length} 段，点击时间戳在播放器里定位）`);
      for (const [t, s2] of extra.transcript) {
        body.push(`> - [${fmtTime(t)}](obsidian://vns?u=${encodeURIComponent(url)}&t=${Math.floor(t)}) ${s2}`);
      }
      body.push("");
    }
    // 只有文案、没有分析：说清为什么，别让笔记看起来像「生成成功但内容空」
    if (item.type === "video" && !hasSummary && !(extra.transcript && extra.transcript.length)) {
      const why = String(this.settings.lastAsrError || "").slice(0, 200);
      body.push(
        `> [!warning] 这篇只有文案：平台没有字幕，本地转录这次也没拿到可用内容${why ? `（${why}）` : ""}。`,
        "> 重新播放一次这个视频再生成，或在「设置 → 转录与环境」里检查转录环境。",
        "",
      );
    }
    return fm.join("\n") + body.join("\n");
  }

  /** 把要点行首的 [mm:ss] 换成可点击的播放定位链接（模型未给时间戳时原样保留） */
  tagFavPoints(text, url) {
    const toSec = (s) => {
      const p = String(s).replace(/：/g, ":").split(":").map((x) => parseInt(x, 10));
      if (p.some((x) => !Number.isFinite(x))) return null;
      if (p.length === 3) return p[0] * 3600 + p[1] * 60 + p[2];
      if (p.length === 2) return p[0] * 60 + p[1];
      return null;
    };
    return String(text || "").split("\n").map((line) => {
      const m = line.match(/^\s*[-*+]\s*\[?(\d{1,2}(?::\d{2}){1,2})\]?\s*(.*)$/);
      if (!m) return line;
      const t = toSec(m[1]);
      if (t === null) return line;
      return `- [${m[1]}](obsidian://vns?u=${encodeURIComponent(url)}&t=${t}) ${m[2]}`;
    }).join("\n");
  }

  /** 去掉行首时间戳，正文只留提炼文字（时间戳交给播放器面板） */
  plainPoints(text) {
    const clean = (s) => String(s || "").replace(/^[-*+]\s+/, "").trim();
    return String(text || "").split("\n").map((line) => {
      const m = line.match(/^\s*[-*+]\s*\[(\d{1,2}(?::\d{2}){1,2})\](?:\([^)]*\))?\s*(.*)$/);
      if (m) { const r = clean(m[2]); return r ? "- " + r : ""; }
      const m2 = line.match(/^\s*[-*+]\s*(\d{1,2}(?::\d{2}){1,2})\s*[｜|·—]?\s*(.*)$/);
      if (m2) { const r = clean(m2[2]); return r ? "- " + r : ""; }
      const m3 = line.match(/^\s*\[(\d{1,2}(?::\d{2}){1,2})\](?:\([^)]*\))?\s*(.*)$/);
      if (m3) { const r = clean(m3[2]); return r ? "- " + r : ""; }
      return line;
    }).join("\n");
  }

  /** 收藏夹分类名 → 安全的目录名（非法字符替换、空名兜底、限长） */
  favCategoryDir(raw) {
    let s = String(raw || "").replace(/[\u0000-\u001f]/g, "").trim();
    // 路径分隔符与 Obsidian/Windows 不允许的字符一律换成短横线
    s = s.replace(/[\\/:*?"<>|#^\[\]]/g, "-");
    s = s.replace(/\s+/g, " ").replace(/-{2,}/g, "-").replace(/^[.\s-]+|[.\s-]+$/g, "").trim();
    if (!s) s = "未分类";
    if (s.length > 60) s = s.slice(0, 60).trim().replace(/[.\s-]+$/g, "") || "未分类";
    return s;
  }

  /* ---------- 收藏夹归属：给「全部收藏」里选中的视频找回分类 ---------- */

  favFolderMapPath() { return ".vns/fav-folder-map.json"; }

  async loadFavFolderMap() {
    if (this._favFolderMap) return this._favFolderMap;
    const map = {};
    try {
      const adapter = this.app.vault.adapter;
      if (await adapter.exists(this.favFolderMapPath())) {
        const j = JSON.parse(await adapter.read(this.favFolderMapPath()));
        // v2 = 由收藏夹接口直接建的全量归属表；更早版本是点页面猜的，数据不可信，直接丢弃
        if (j && j.v === 2 && j.map && typeof j.map === "object") Object.assign(map, j.map);
        else if (j && j.map) console.debug("[vns] 旧版收藏夹归属缓存已忽略（不可信），将用接口重建");
      }
    } catch (e) { console.debug("[vns] 收藏夹归属缓存读取失败", e.message); }
    this._favFolderMap = map;
    return map;
  }

  async saveFavFolderMap() {
    try {
      const adapter = this.app.vault.adapter;
      if (!(await adapter.exists(".vns"))) await adapter.mkdir(".vns");
      const map = this._favFolderMap || {};
      await adapter.write(this.favFolderMapPath(), JSON.stringify({ v: 2, at: Date.now(), map }));
    } catch (e) { console.debug("[vns] 收藏夹归属缓存写入失败", e.message); }
  }

  /**
   * 反查一条收藏属于哪个收藏夹。
   * 顺序：显式字段 → 持久缓存 → 收藏夹列表里已缓存的条目 → 逐个收藏夹翻（每个夹每会话只扫一次）。
   * 查不到就返回空串（= 未分类），不阻塞生成。
   */
  async resolveFavFolder(item, opts) {
    opts = opts || {};
    const id = String((item && item.id) || "");
    if (!id) return "";
    const explicit = opts.subFolder || item.folderName || item.collectionName || item.collectFolderName || "";
    if (explicit) return explicit;
    const map = await this.loadFavFolderMap();
    if (map[id]) return map[id];
    if (this.settings.favGuessFolder === false) return "";
    // 之前同步过某个收藏夹的话，缓存里已经有归属
    const cache = this._favCache || {};
    const folders = Array.isArray(cache.folders) ? cache.folders : [];
    for (const key of Object.keys(cache.bySource || {})) {
      if (!key) continue;
      const rows = ((cache.bySource[key] || {}).items) || [];
      if (!rows.some((r) => String(r.id) === id)) continue;
      const f = folders.find((x) => String(x.id) === String(key));
      const name = (f && f.name) || "";
      if (name) { map[id] = name; await this.saveFavFolderMap(); return name; }
    }
    // 走收藏夹接口建全量归属表（缓存在 .vns/fav-folder-map.json）
    try {
      const { fwv } = this.getFavWebviews();
      const ok = await this.waitDouyinPage(fwv, 20000).catch(() => false);
      if (!ok) return "";
      const got = await this.mapFavFolders(fwv, [id]);
      const name = (got && got.map && got.map[id]) || "";
      if (name) return name;
      return "";
    } catch (e) {
      console.debug("[vns] 收藏夹归属识别失败", e.message);
      return "";
    }
  }

  /** 从收藏夹详情退回「收藏夹」列表（先试 history.back，不行再重载页面） */
  /** 单条收藏 → 一篇笔记 */
  async importFavItem(item, mode, opts) {
    opts = opts || {};
    // 按抖音收藏夹分类落盘：每个分类一个目录（默认直接在库根目录，可用设置指定父目录）
    const parent = normalizePath(String(this.settings.favFolder || "").replace(/^\/+|\/+$/g, ""));
    // 「全部收藏」里选中的视频本身不带分类，尽量反查它属于哪个收藏夹（有缓存；查不到就归「未分类」）
    let catName = opts.subFolder || item.folderName || item.collectionName || item.collectFolderName || "";
    if (!catName) {
      try { catName = await this.resolveFavFolder(item, opts); } catch (e) { console.debug("[vns] 收藏夹归属识别失败", e.message); }
    }
    const cat = this.favCategoryDir(catName);
    const folder = parent ? normalizePath(`${parent}/${cat}`) : cat;
    const title = this.favTitle(item);
    const url = `https://www.douyin.com/video/${item.id}`;
    await ensureFolder(this.app, folder);

    let transcript = [];
    // 抖音没有字幕轨，时间戳只能来自本地转录：重模式走 opts.transcribe，轻模式按设置默认也转录
    // 超过 30 分钟的视频不自动转录（Whisper 太慢），可改用重模式手动触发
    const maxMin = Number(this.settings.favAsrMaxMin) > 0 ? Number(this.settings.favAsrMaxMin) : 30;
    const durOk = !item.dur || Number(item.dur) <= maxMin * 60;
    const wantAsr =
      item.type === "video" &&
      durOk &&
      this.settings.asrEnabled &&
      (mode === "heavy" ? opts.transcribe !== false : this.settings.favLightTranscribe !== false);
    if (wantAsr && mode !== "heavy") new Notice("正在本地转录音频，用于生成带时间戳的要点…");
    if (wantAsr) {
      // 不落盘：把直链交给 asr_bridge，由它自己下载到临时目录再转录
      const tryAsr = (mediaUrl) => this.localTranscript({ kind: "douyin", id: item.id, url, mediaUrl: mediaUrl || "", duration: item.dur });
      transcript = await tryAsr(item.play);
      let bad = transcriptLooksBad(transcript, item.dur);
      if (!transcript.length || bad) {
        const why = String(this.settings.lastAsrError || "") + (bad ? " 转录结果异常（占位片/广告音轨）" : "");
        const retryable = bad || /does not contain any stream|没有音轨|Invalid argument|占位|下载的文件太小|403|404|Forbidden|timed out|转录结果异常/i.test(why);
        if (retryable) {
          try {
            const fresh = await this.resolveDouyinPlay(item.id);
            const cands = ((fresh && fresh.urls) || []).filter((u) => isRealPlayUrl(u) && u !== item.play).slice(0, 3);
            if (cands.length) new Notice(`这条视频的直链像占位片/已过期，重新解析后再试（${cands.length} 条候选）…`, 5000);
            for (const u of cands) {
              transcript = await tryAsr(u);
              bad = transcriptLooksBad(transcript, item.dur);
              if (transcript.length && !bad) break;
            }
          } catch (e) {
            console.debug("[vns] 直链重解析失败", e && e.message);
          }
        }
      }
      if (!transcript.length || bad) {
        // 坏结果不要写进面板（时间戳会全错），也不要进笔记
        if (bad) {
          const chars = transcript.reduce((n, r) => n + String(r[1] || "").length, 0);
          this.settings.lastAsrError = `转录结果异常（${transcript.length} 段 / 共 ${chars} 字），多半拿到的是占位片或广告音轨`;
        }
        transcript = [];
        await this.writeFavFolderProbe({
          tag: "asr-empty", at: new Date().toISOString(), id: String(item.id || ""),
          dur: item.dur || 0, play: String(item.play || "").slice(0, 60),
          err: String(this.settings.lastAsrError || "").slice(0, 300),
        }).catch(() => {});
      }
    }

    // 单条生成 + 打开了「智能兜底」：转录没拿到东西就改走画面笔记。
    // 批量默认不走这条（每条多探一次音轨、多抽几十帧，会明显变慢）
    if (!transcript.length && opts.smart === true && this.settings.favSmartRoute === true && !this.visionModelHint()) {
      try {
        const favLink = { kind: "douyin", id: item.id, url, duration: item.dur || 0, mediaUrl: item.play || "" };
        return await this.generateVisualNote(favLink, { folder });
      } catch (e) {
        console.debug("[vns] 收藏画面笔记兜底失败", (e && e.message) || e);
      }
    }

    let summary = "";
    // 带时间标记交给模型，要点里才能给出真实时间戳
    const bodyText = transcript.length
      ? transcript.map((x) => `[${fmtTime(x[0])}] ${x[1]}`).join("\n")
      : String(item.desc || "");
    if (opts.summarize && this.hasLlm() && bodyText.trim().length > 40) {
      try {
        summary = await this.summarize({ title, author: item.author }, bodyText, { withTimestamps: transcript.length > 0 });
      } catch (e) { console.debug("[vns] 收藏摘要失败", e.message); }
    }

    const md = this.buildFavNote(item, { title, transcript, summary });
    const path = uniquePath(this.app, folder, slug(title));
    await this.app.vault.create(path, md);
    // 概要 + 时间戳存到隐藏目录 .vns/panels：播放器下方的面板直接读这份，抖音笔记也能显示时间戳
    try {
      const sp = splitSummary(summary);
      const pts = this.parseFavPoints(sp.points);
      const rows = transcript.length ? transcript : pts;
      // 有逐字稿时要点那几条时间戳才当「章节」大纲；没有逐字稿时它已经是「时间戳」了，再放一遍是重复
      const outlineRows = transcript.length ? pts : [];
      const data = { title, overview: sp.overview || "", outline: outlineRows, transcript: rows };
      await this.savePanelData({ id: item.id, url }, data);
      // 从笔记里的链接打开播放器时 panelKey 可能落到 URL 上，两个 key 都写一份更稳
      if (this.panelKey({ id: item.id }) !== this.panelKey({ url })) await this.savePanelData({ url }, data);
    } catch (e) { console.debug("[vns] 面板数据保存失败", e.message); }
    return path;
  }

  /** 从要点文本里抠出带时间的行，作为没有逐字稿时的「时间戳」列表 */
  parseFavPoints(text) {
    const rows = [];
    for (const line of String(text || "").split(/\r?\n/)) {
      const m = line.match(/^\s*[-*+]\s*\[?(\d{1,2}(?::\d{2}){1,2})\]?\s*(.*)$/);
      if (!m) continue;
      const p = m[1].split(":").map((x) => parseInt(x, 10));
      if (p.some((x) => !Number.isFinite(x))) continue;
      const sec = p.length === 3 ? p[0] * 3600 + p[1] * 60 + p[2] : p[0] * 60 + p[1];
      const txt = m[2].replace(/^\([^)]*\)\s*/, "").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/\*\*/g, "").trim();
      if (txt) rows.push([sec, txt]);
    }
    return rows;
  }

  pickLocalVideo(cb) {
    new LocalChooserModal(this.app,
      () => new LocalVideoSuggest(this.app, cb).open(),
      () => this.pickLocalFileFromDisk(cb)).open();
  }

  askTime(current, duration) {
    return new Promise((resolve) => new TimeModal(this.app, current, duration, resolve).open());
  }

  async insertIntoActiveNote(line, link) {
    let file = this.app.workspace.getActiveFile();
    if (!file || file.extension !== "md") {
      const path = link && this.lookupNote(link.url);
      if (path) file = this.app.vault.getAbstractFileByPath(path);
    }
    if (!file) {
      if (!link) throw new Error("没有可用笔记，先生成一篇");
      file = await this.importLink(link.url);
    }
    const add = (data) => {
      const marker = "## 时间戳";
      if (data.includes(marker)) return `${data.trimEnd()}\n${line}\n`;
      return `${data.trimEnd()}\n\n${marker}\n\n${line}\n`;
    };
    if (this.app.vault.process) await this.app.vault.process(file, add);
    else {
      const cur = await this.app.vault.read(file);
      await this.app.vault.modify(file, add(cur));
    }
  }

  /** 把一帧 PNG 存进库内，返回相对路径（供笔记里 ![[...]] 引用） */
  async saveFrameImage(link, t, dataUrl) {
    const b64 = String(dataUrl || "").split(",")[1] || "";
    if (!b64) throw new Error("画布是空的，先让画面出图再截");
    const bytes = Buffer.from(b64, "base64");
    const title = (link && (link.title || link.id)) || "frame";
    const root = String(this.settings.inboxFolder || "Clippings").replace(/^\/+|\/+$/g, "") || "Clippings";
    const folder = normalizePath(`${root}/_frames`);
    await ensureFolder(this.app, folder);
    const stamp = fmtTime(t).replace(/[:]/g, "-");
    const path = uniquePath(this.app, folder, `${slug(title)} ${stamp}`, "png");
    await this.app.vault.createBinary(path, bytes);
    return path;
  }

  /**
   * 视频笔记索引页（MOC）：把所有带 source 的视频笔记按平台分组列出来。
   * 纯 metadataCache 读，不打开任何文件。
   */
  async buildVideoNoteIndex() {
    const rows = [];
    for (const f of this.app.vault.getMarkdownFiles()) {
      const fm = this.app.metadataCache.getFileCache(f)?.frontmatter;
      if (!fm || !fm.source) continue;
      const platform = fm.platform || platformOf({ url: String(fm.source) });
      if (!platform) continue;
      rows.push({
        path: f.path,
        title: String(fm.title || f.basename),
        platform,
        duration: Number(fm.duration || 0),
        created: String(fm.created || ""),
        status: String(fm.note_status || ""),
      });
    }
    if (!rows.length) { new Notice("还没有视频笔记（先用链接生成几篇）", 6000); return; }
    const order = ["bilibili", "douyin", "youtube", "weixin", "local"];
    const label = { bilibili: "B站", douyin: "抖音", youtube: "YouTube", weixin: "公众号", local: "本地文件" };
    rows.sort((a, b) => (b.created || "").localeCompare(a.created || "") || a.title.localeCompare(b.title));

    const lines = ["---", "title: \"视频笔记索引\"", "tags:", "  - videos", "  - moc", "---", "",
      `# 视频笔记索引`, "",
      `共 ${rows.length} 篇，按平台分组、新的在前。由「Video Note Studio：生成视频笔记索引页」自动生成，重新生成会覆盖。`, ""];
    for (const p of order.concat([...new Set(rows.map((r) => r.platform))].filter((x) => !order.includes(x)))) {
      const group = rows.filter((r) => r.platform === p);
      if (!group.length) continue;
      lines.push(`## ${label[p] || p}（${group.length}）`, "");
      for (const r of group) {
        const dur = r.duration ? ` · ${fmtTime(r.duration)}` : "";
        const st = r.status === "stub" ? " · 未生成概要" : "";
        lines.push(`- [[${r.path.replace(/\.md$/, "")}|${r.title}]]${dur}${st}`);
      }
      lines.push("");
    }
    const dir = "_meta";
    await ensureFolder(this.app, dir);
    const path = normalizePath(`${dir}/视频笔记索引.md`);
    const text = lines.join("\n");
    const exist = this.app.vault.getAbstractFileByPath(path);
    if (exist instanceof TFile) await this.app.vault.modify(exist, text);
    else await this.app.vault.create(path, text);
    new Notice(`索引页已更新：${path}（${rows.length} 篇）`, 6000);
    try { await this.app.workspace.getLeaf("tab").openFile(this.app.vault.getAbstractFileByPath(path)); } catch (e) { /* ignore */ }
  }

  /**
   * 把笔记里的「金句」「概念」导出成 Anki 可导入的 CSV。
   * 金句 → 正面写来源与时间戳线索，背面是原话；概念 → 正面术语，背面解释。
   */
  async exportQuotesToAnki() {
    const file = this.app.workspace.getActiveFile();
    if (!file || file.extension !== "md") { new Notice("先打开一篇视频笔记", 5000); return; }
    const text = await this.app.vault.cachedRead(file);
    const sec = (name) => {
      const re = new RegExp(`^##\\s*${name}\\s*$([\\s\\S]*?)(?=^##\\s|\\s*$)`, "m");
      const m = re.exec(text);
      return m ? m[1] : "";
    };
    const cards = [];
    const title = (this.app.metadataCache.getFileCache(file)?.frontmatter || {}).title || file.basename;
    for (const line of sec("金句").split("\n")) {
      const t = line.replace(/^\s*>\s?/, "").trim();
      if (!t || t.startsWith("#")) continue;
      cards.push([`「${title}」里的一句话`, t]);
    }
    for (const line of sec("概念").split("\n")) {
      const m = /^\s*[-*]\s*\*\*(.+?)\*\*[：:]\s*(.+)$/.exec(line);
      if (m) cards.push([m[1].trim(), m[2].trim()]);
    }
    if (!cards.length) { new Notice("这篇笔记里没有「金句」或「概念」小节", 6000); return; }
    const esc = (s) => `"${String(s).replace(/"/g, '""')}"`;
    const csv = ["Front,Back", ...cards.map(([a, b]) => `${esc(a)},${esc(b)}`)].join("\n");
    const dir = "_meta";
    await ensureFolder(this.app, dir);
    const path = uniquePath(this.app, dir, `Anki-${slug(title)}`, "csv");
    await this.app.vault.create(path, csv);
    new Notice(`已导出 ${cards.length} 张卡片：${path}（Anki 里「导入文件」即可）`, 10000);
  }

  /**
   * 就当前视频提问：拿逐字稿当上下文，答案里尽量带时间戳。
   * 逐字稿优先用播放器面板缓存（生成笔记时会落盘），没有就退回笔记正文。
   */
  async askAboutVideo(presetQuestion) {
    const leaf = this.app.workspace.getLeavesOfType(VIEW_TYPE_PLAYER)[0];
    const view = leaf && leaf.view instanceof VideoPlayerView ? leaf.view : null;
    const link = view && view.link;
    if (!link) { new Notice("先打开视频播放器并加载一个视频", 5000); return; }
    if (!this.hasLlm()) { new Notice("先配置模型（设置 → 模型 API）", 6000); return; }

    const go = async (q) => {
      if (!q) return;
      this.setStatus && this.setStatus("正在就视频提问…");
      new Notice("正在读逐字稿并回答…", 3000);
      try {
        const data = await this.loadPanelData(link);
        const rows = (data && data.transcript) || [];
        let material = rows.map(([t, s]) => `[${fmtTime(t)}] ${s}`).join("\n");
        if (!material) {
          const bound = this.lookupNote(link.url);
          const f = bound ? this.app.vault.getAbstractFileByPath(bound) : null;
          if (f instanceof TFile) material = (await this.app.vault.cachedRead(f)).slice(0, 24000);
        }
        if (!material) { new Notice("这个视频还没有逐字稿：先生成笔记（会顺带存逐字稿）", 8000); return; }
        // ⑥ 长逐字稿只挑和问题相关的段：按问题里的词给每行打分，带上前后各一行上下文
        if (rows.length && material.length > 9000) {
          material = pickRelevantTranscript(rows, q);
          if (!material) material = rows.map(([t, s]) => `[${fmtTime(t)}] ${s}`).join("\n").slice(0, 26000);
        }
        // ④ 稳定内容（逐字稿）放前面、问题放最后：同一视频连续提问时前缀一致，服务商的自动前缀缓存能命中
        const ans = await chat(this.settings, [
          { role: "system", content: "你只根据给出的逐字稿回答，不要编造。回答里引用原文时带上 [mm:ss] 时间戳；逐字稿里没有的就直说没有。" },
          { role: "user", content: `标题：${link.title || link.id}\n\n逐字稿：\n${material.slice(0, 26000)}` },
          { role: "user", content: `问题：${q}` },
        ], { model: this.settings.noteModel, maxTokens: 2000, temperature: 0.2, tag: "视频提问" });
        const text = String(ans || "").trim() || "（模型没有返回内容）";
        await this.showAnswer(link, q, text);
      } catch (e) {
        new Notice(`提问失败：${(e && e.message) || e}`, 9000);
      }
    };

    if (presetQuestion) return go(presetQuestion);
    new UrlModal(this.app, (q) => go(q), "", `就「${String(link.title || link.id).slice(0, 20)}」提问`, "提问").open();
  }

  /** 答案单独开一个 Markdown 弹窗，顺手给「插入到笔记」按钮 */
  async showAnswer(link, question, answer) {
    const modal = new Modal(this.app);
    modal.titleEl.setText("视频问答");
    const c = modal.contentEl;
    c.createEl("h3", { text: question });
    const body = c.createDiv({ cls: "vns-doc-body" });
    await MarkdownRenderer.render(this.app, answer, body, "", this);
    const row = c.createDiv({ cls: "vns-doc-row" });
    const b1 = row.createEl("button", { cls: "vns-btn mod-cta", text: "插入到笔记" });
    b1.onclick = async () => {
      try {
        await this.insertIntoActiveNote(`### 问：${question}\n\n${answer}\n`, link);
        new Notice("已插入笔记", 4000);
        modal.close();
      } catch (e) { new Notice(`插入失败：${(e && e.message) || e}`, 6000); }
    };
    const b2 = row.createEl("button", { cls: "vns-btn", text: "关闭" });
    b2.onclick = () => modal.close();
    modal.open();
  }

  async timestampToNote() {
    const leaf = this.app.workspace.getLeavesOfType(VIEW_TYPE_PLAYER)[0];
    if (leaf && leaf.view instanceof VideoPlayerView) return leaf.view.captureTimestamp();
    const sec = await this.askTime(0, 0);
    if (sec === null) return;
    await this.insertIntoActiveNote(`- [${fmtTime(sec)}]() `, null);
  }

  /* ---------- 元数据 / 转录 ---------- */
  hasLlm() { return !!(this.settings.magpieEnabled || this.settings.llmApiKey); }

  /** 统一进度回调：没人接就静默，回调自己出错也不影响主流程 */
  progressReporter(opts) {
    const fn = opts && opts.onProgress;
    return (ev) => { try { if (typeof fn === "function") fn(ev); } catch (e) { /* ignore */ } };
  }

  async fetchMagpieModels() {
    const base = (this.settings.magpieBaseUrl || "http://127.0.0.1:3425/v1").replace(/\/+$/, "");
    const res = await requestUrl({ url: `${base}/models`, method: "GET", throw: false });
    if (res.status >= 400) throw new Error(`HTTP ${res.status}`);
    const data = res.json || JSON.parse(res.text || "{}");
    return (data.data || []).map((m) => m.id).filter(Boolean).sort();
  }

  /** B站 CDN 校验 Referer，必须给直链请求补上，否则 403。
   *  注意：不能设 Origin——设了会让 cors 校验把请求变成需要预检的跨域请求而失败。 */
  setupBiliReferer() {
    try {
      const electron = require("electron");
      const remote = electron.remote;
      let session = null;
      let where = "";
      // 优先注入「当前窗口自己的 session」：Obsidian 主窗口通常不是 defaultSession，
      // 注错 session 会表现为「注入成功但视频仍 403」。
      try {
        if (remote && typeof remote.getCurrentWebContents === "function") {
          const wc = remote.getCurrentWebContents();
          if (wc && wc.session) { session = wc.session; where = "webContents"; }
        }
      } catch (e) { /* ignore */ }
      if (!session && remote && remote.session && remote.session.defaultSession) {
        session = remote.session.defaultSession;
        where = "defaultSession(remote)";
      }
      if (!session && electron.session && electron.session.defaultSession) {
        session = electron.session.defaultSession;
        where = "defaultSession";
      }
      if (!session || !session.webRequest) {
        console.debug("[vns] 没有 webRequest 权限，B站 直链可能 403");
        this._biliRefererOk = false;
        return;
      }
      const isCdn = (host) => /(^|\.)(bilivideo\.(com|cn)|akamaized\.net|szbdyd\.com|hdslb\.com|biliapi\.net)$/i.test(host);
      this._biliHits = this._biliHits || [];
      session.webRequest.onBeforeSendHeaders({ urls: ["*://*/*"] }, (details, callback) => {
        try {
          const host = new URL(details.url).hostname;
          if (!isCdn(host)) { callback({}); return; }
          const h = details.requestHeaders || {};
          h["Referer"] = "https://www.bilibili.com/";
          h["Origin"] = "https://www.bilibili.com";
          if (this._biliHits.length < 6) {
            this._biliHits.push({ host, hadRef: !!(details.requestHeaders || {}).Referer });
            try {
              nodeFs.writeFileSync(nodePath.join(nodeOs.tmpdir(), "vns-bili-hits.json"),
                JSON.stringify({ where, hits: this._biliHits }, null, 2));
            } catch (e3) { /* ignore */ }
          }
          callback({ requestHeaders: h });
        } catch (e) { callback({}); }
      });
      this._biliRefererOk = true;
      this._biliRefererWhere = where;
      console.debug("[vns] B站 Referer 注入已安装 ->", where);
    } catch (e) {
      this._biliRefererOk = false;
      console.debug("[vns] 安装 B站 Referer 失败", e.message);
    }
  }

  hasBiliLogin() { return !!(this.settings.biliCookies && this.settings.biliCookies.SESSDATA); }

  biliCookieHeader() {
    return Object.entries(this.settings.biliCookies || {}).map(([k, v]) => `${k}=${v}`).join("; ");
  }

  /**
   * 本地媒体服务：两种用途
   *  1) /media?u=<CDN 地址> —— 补 Referer/Origin（<video> 带不了请求头，B站 CDN 会 403）；
   *  2) /local?p=<绝对路径> —— 把磁盘上的音视频通过 http 传给 <video>（file:// 与 app://local/ 都会被拦）。
   * 只监听 127.0.0.1；CDN 只放行已知域名，本地文件只放行本次会话里确实打开过的路径；
   * 上游一律用 Node 的 http/https/fs（浏览器的 fetch 不允许设置 Referer）。
   */
  /**
   * 百度网盘的「在线播放」页：pan.baidu.com/play/video#/video?path=<文件绝对路径>
   * 这种地址里只有路径、没有任何 token，所以可以永久存进笔记；
   * 每次打开时再拿登录态去换当次有效的 HLS 播放地址。
   */
  isBaiduPlayUrl(url) {
    return /^https?:\/\/pan\.baidu\.com\/play\/video/i.test(String(url || ""));
  }

  /** 百度分享链接（/s/xxx 或 /share/init?surl=xxx） */
  isBaiduShareUrl(url) {
    return /^https?:\/\/pan\.baidu\.com\/(s\/|share\/init)/i.test(String(url || ""));
  }

  /**
   * 等隐藏 webview 的这次导航就绪。
   * 直接轮询 executeJavaScript 有个坑：guest 还没接上时它**永不 settle**，
   * 每次 3s 超时白等，冷启动第一次尤其明显（表现为「第一次总是失败，第二次就好」）。
   */
  waitWebviewNav(wv, ms) {
    return new Promise((resolve) => {
      let done = false;
      const ok = () => {
        if (done) return;
        done = true;
        try { wv.removeEventListener("dom-ready", ok); wv.removeEventListener("did-finish-load", ok); } catch (e) { /* ignore */ }
        resolve();
      };
      try { wv.addEventListener("dom-ready", ok); wv.addEventListener("did-finish-load", ok); } catch (e) { /* ignore */ }
      setTimeout(ok, Math.max(4000, Number(ms) || 9000));
    });
  }

  /**
   * 只有一条分享链接时也能直连插件播放器——前提是「这是你自己的分享」：
   * 解锁分享页 → 从页面标题拿到文件名 → 在你自己网盘里按名字找到同一个文件 → 再按 play/video 取 HLS。
   * 任何一步不确定（不是本人的分享、找不到同名文件、同名的有多个）就返回 null，让上层退回内嵌浏览器，
   * 绝不猜一个可能不一样的视频。
   */
  async resolveBaiduShareToHls(shareUrl, hintName, timeoutMs) {
    if (typeof document === "undefined") throw new Error("当前环境不能渲染网页");
    const budget = Math.max(15000, Number(timeoutMs) || 45000);
    const box = document.createElement("div");
    box.className = "vns-hidden-wv";
    document.body.appendChild(box);
    const wv = document.createElement("webview");
    wv.setAttribute("partition", WEB_PARTITION);
    wv.setAttribute("webpreferences", "backgroundThrottling=false");
    wv.setAttribute("useragent", BROWSER_UA);
    wv.style.width = "100%";
    wv.style.height = "100%";
    box.appendChild(wv);
    const inFrame = (js) => wv.executeJavaScript(js, true).catch(() => "");
    const inTime = (p, ms) => Promise.race([p, new Promise((r) => setTimeout(() => r(""), ms))]);
    const deadline = Date.now() + budget;
    try {
      const nav = this.waitWebviewNav(wv, 12000);
      wv.setAttribute("src", shareUrl);
      await nav;
      // 1) 页面加载完：标题里带文件名，且能看到「取消分享」（只有分享者本人会看到）
      // 分享文案里已经给了文件名时就不用等标题（省两秒）
      let name = String(hintName || "").trim();
      let ownerView = false;
      while (Date.now() < deadline) {
        await new Promise((r) => setTimeout(r, 900));
        const raw = await inTime(inFrame(
          "(() => { const t = document.title || ''; const b = (document.body && document.body.innerText) || '';"
          + " return JSON.stringify({ t, owner: b.indexOf('取消分享') >= 0, body: b.slice(0, 400) }); })()"), 3500);
        if (!raw) continue;
        let st = null;
        try { st = JSON.parse(raw); } catch (e) { st = null; }
        if (!st) continue;
        // 百度把标题写成「<文件名>_免费高速下载|百度网盘-分享无限制」，先把后缀剥掉再取文件名
        const titleRaw = String(st.t || "").replace(/[_|]\s*(免费高速下载|百度网盘)[\s\S]*$/i, "").trim();
        const cand = titleRaw || String(st.body || "").trim();
        const m = /([^\s/\\][^\n\r/\\]*\.(?:mp4|mkv|mov|m4v|avi|ts|flv|webm))$/i.exec(cand)
          || /([^\s/\\][^\n\r/\\]*\.(?:mp4|mkv|mov|m4v|avi|ts|flv|webm))/i.exec(cand);
        if (m) name = m[1];
        ownerView = !!st.owner;
        if (name && ownerView) break;
      }
      if (!name || !ownerView) return null;
      // 2) 在自己网盘里按文件名找（只认同名的视频文件）
      const found = await inTime(inFrame(
        `fetch('/api/search?dir=%2F&recursion=1&key=' + encodeURIComponent(${JSON.stringify(name)})
          + '&web=1&app_id=250528&channel=chunlei&clienttype=0', { credentials: 'include' })
          .then((r) => r.json()).then((j) => JSON.stringify({
            errno: j.errno,
            files: (j.list || []).filter((f) => !f.isdir && String(f.server_filename) === ${JSON.stringify(name)})
              .sort((a, b) => (b.size || 0) - (a.size || 0))
              .map((f) => ({ path: f.path, size: f.size })),
          })).catch(() => '')`), 12000);
      let hits = [];
      try { hits = (JSON.parse(found || "{}").files) || []; } catch (e) { hits = []; }
      if (!hits.length || !hits[0].path) return null;
      // 3) 用 play/video 地址取 HLS（和手动贴链接走的是同一条路）
      const playUrl = `https://pan.baidu.com/play/video#/video?path=${encodeURIComponent(hits[0].path)}&t=0`;
      // 这里只是 hash 变化，dom-ready 不一定再触发，所以不等导航、直接轮询它自己发出的 streaming 请求
      wv.setAttribute("src", playUrl);
      const playlistUrl = await (async () => {
        while (Date.now() < deadline) {
          await new Promise((r) => setTimeout(r, 800));
          const got = await inTime(inFrame(
            "(() => { const e = performance.getEntriesByType('resource').filter((x) => /\\/api\\/streaming/.test(x.name));"
            + " const big = e.filter((x) => (x.transferSize || 0) > 4000);"
            + " return (big.length ? big[big.length - 1] : e[e.length - 1] || {}).name || ''; })()"), 3000);
          if (got && /\/api\/streaming/.test(got)) return got;
        }
        return "";
      })();
      if (!playlistUrl) return null;
      // 列表可能有 1MB 多（带字幕轨），给足时间；冷启动这一次尤其慢
      const text = await inTime(inFrame(
        `fetch(${JSON.stringify(playlistUrl)}, { credentials: 'include' }).then((r) => r.text())
          .then((t) => (t.slice(0, 7) === '#EXTM3U' ? t : '')).catch(() => '')`), 20000);
      if (!text || text.indexOf("#EXTM3U") !== 0) return null;
      return { playUrl, playlistUrl, text, name };
    } finally {
      try { wv.remove(); } catch (e) { /* ignore */ }
      try { box.remove(); } catch (e) { /* ignore */ }
    }
  }

  /** 取 play/video 地址里的文件绝对路径 */
  baiduPlayPath(url) {
    const raw = String(url || "");
    const i = raw.indexOf("path=");
    if (i < 0) return "";
    const tail = raw.slice(i + 5).split("&")[0];
    try { return decodeURIComponent(tail); } catch (e) { return tail; }
  }

  /** 网盘登录态 Cookie（persist:vns-web 分区），5 分钟内复用 */
  async baiduCookieHeader() {
    const now = Date.now();
    if (this._baiduCookie && this._baiduCookieAt && now - this._baiduCookieAt < 5 * 60 * 1000) return this._baiduCookie;
    try {
      const remote = require("electron").remote;
      const ses = remote.session.fromPartition(WEB_PARTITION);
      const list = await ses.cookies.get({ domain: ".baidu.com" });
      const header = (list || []).map((c) => `${c.name}=${c.value}`).join("; ");
      this._baiduCookie = header;
      this._baiduCookieAt = now;
      return header;
    } catch (e) {
      return this._baiduCookie || "";
    }
  }

  /**
   * 网盘播放地址必须现算：/api/streaming 的 sign / jsToken 是页面 JS 给的。
   * 所以开一个隐藏 webview 跑一次播放页，等它自己请求出 m3u8 就把它捞回来，页面随即销毁。
   */
  async mintBaiduHls(url, timeoutMs) {
    if (typeof document === "undefined") throw new Error("当前环境不能渲染网页");
    const budget = Math.max(9000, Number(timeoutMs) || 25000);
    const box = document.createElement("div");
    box.className = "vns-hidden-wv";
    document.body.appendChild(box);
    const wv = document.createElement("webview");
    wv.setAttribute("partition", WEB_PARTITION);
    wv.setAttribute("webpreferences", "backgroundThrottling=false");
    wv.setAttribute("useragent", BROWSER_UA);
    wv.style.width = "100%";
    wv.style.height = "100%";
    box.appendChild(wv);
    const read = () => wv.executeJavaScript(
      "(() => { const e = performance.getEntriesByType('resource').filter((x) => /\\/api\\/streaming/.test(x.name));"
      + " const big = e.filter((x) => (x.transferSize || 0) > 4000);"
      + " return (big.length ? big[big.length - 1] : e[e.length - 1] || {}).name || ''; })()", true).catch(() => "");
    // executeJavaScript 在 guest 还没接上时可能永不 settle：每次读都要单独限时，
    // 否则 while 循环会永远停在这里，finally 也执行不到，隐藏 webview 反而泄漏
    // executeJavaScript 在 guest 还没接上时可能永不 settle：每次读都要单独限时，
    // 否则 while 循环会永远停在这里，finally 也执行不到，隐藏 webview 反而泄漏
    const readInTime = (ms) => Promise.race([read(), new Promise((r) => setTimeout(() => r(""), ms))]);
    const readText = (u) => wv.executeJavaScript(
      `fetch(${JSON.stringify(u)}, { credentials: 'include' }).then((r) => r.text()).then((t) => (t.slice(0, 7) === '#EXTM3U' ? t : '')).catch(() => '')`, true).catch(() => "");
    try {
      const nav = this.waitWebviewNav(wv, 12000);
      wv.setAttribute("src", url);
      await nav;
      const started = Date.now();
      while (Date.now() - started < budget) {
        await new Promise((r) => setTimeout(r, 800));
        const found = await readInTime(3000);
        if (found && /\/api\/streaming/.test(found)) {
          // 列表文本必须在页面里取（签名绑会话；服务端拿去是 errno -6），分片则不需要 Cookie
          const text = await Promise.race([readText(found), new Promise((r) => setTimeout(() => r(""), 8000))]);
          if (text && text.indexOf("#EXTM3U") === 0) return { url: found, text };
        }
      }
      return null;
    } finally {
      try { wv.remove(); } catch (e) { /* ignore */ }
      try { box.remove(); } catch (e) { /* ignore */ }
    }
  }

  /** 把网盘 m3u8 变成本机可播地址（走 ensureMediaProxy 的 /hls） */
  async hlsProxyUrl(target) {
    await this.ensureMediaProxy();
    const port = this._mediaProxyPort;
    if (!port || !this._proxyToken) throw new Error("本机媒体服务没起来");
    return `http://127.0.0.1:${port}/hls?t=${this._proxyToken}&u=${encodeURIComponent(target)}`;
  }

  /** 把页面里取到的播放列表文本交给本机服务，拿回一个本机播放列表地址 */
  async publishHls(base, text) {
    await this.ensureMediaProxy();
    const port = this._mediaProxyPort;
    if (!port || !this._proxyToken) throw new Error("本机媒体服务没起来");
    const res = await fetch(`http://127.0.0.1:${port}/hls/put?t=${this._proxyToken}`, {
      method: "POST",
      headers: { "Content-Type": "text/plain" },
      body: JSON.stringify({ base, text }),
    });
    const j = await res.json().catch(() => null);
    if (!j || !j.key) throw new Error("播放列表提交失败");
    return `http://127.0.0.1:${port}/hls?t=${this._proxyToken}&k=${j.key}`;
  }

  /** 懒加载 hls.js（随插件目录一起分发，和 pdfjs.pack 一样属于外部资源） */
  async ensureHlsJs() {
    if (this._hlsLib) return this._hlsLib;
    if (!this._hlsLoading) {
      this._hlsLoading = (async () => {
        const dir = this.manifest && this.manifest.dir;
        if (!dir) throw new Error("拿不到插件目录，找不到 hls.js");
        let code = "";
        try {
          code = await this.app.vault.adapter.read(`${dir}/hls.light.min.js`);
        } catch (e) {
          throw new Error("缺少 hls.light.min.js（插件目录里没这个文件）");
        }
        // 直接按 UMD 跑：库里会看 module/exports，赋值落在我们传进去的对象上。
        // 别用 Object.create(window) 做沙箱——Window 的 window 属性是只读的，赋值直接抛。
        const mod = { exports: {} };
        const factory = new Function("module", "exports",
          `${code}\n;return (module.exports && (module.exports.Hls || module.exports.default)) || (typeof Hls !== "undefined" ? Hls : null);`);
        const Hls = factory(mod, mod.exports);
        try { delete window.Hls; } catch (e) { /* 清掉库顺手挂到全局的那份 */ }
        if (!Hls || typeof Hls.isSupported !== "function" || !Hls.isSupported()) {
          throw new Error("这个内核不支持 HLS（MSE 不可用）");
        }
        this._hlsLib = Hls;
        return Hls;
      })().finally(() => { this._hlsLoading = null; });
    }
    return this._hlsLoading;
  }

  async ensureMediaProxy() {
    if (this._mediaProxy) {
      if (this._mediaProxyReady) await this._mediaProxyReady.catch(() => {});
      return this._mediaProxyPort;
    }
    const httpMod = require("http");
    const httpsMod = require("https");
    const fsMod = nodeFs;
    const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36";
    const allowed = /(^|\.)(bilivideo\.(com|cn)|akamaized\.net|szbdyd\.com|hdslb\.com|biliapi\.net|douyinvod\.com|bytecdn\.cn|byteimg\.com|douyinpic\.com|ibytedtos\.com|amemv\.com|snssdk\.com|douyin\.com|pcs\.baidu\.com|baidupcs\.com|pan\.baidu\.com)$/i;
    const refererFor = (host) => (/bilibili|bilivideo|hdslb|akamaized|szbdyd/i.test(host) ? "https://www.bilibili.com"
      : /baidu/i.test(host) ? "https://pan.baidu.com"
      : "https://www.douyin.com");
    this._localAllowed = this._localAllowed || new Set();
    // 会话级随机令牌：别的网页即使扫到端口，没有令牌也读不到内容
    if (!this._proxyToken) this._proxyToken = require("crypto").randomBytes(24).toString("hex");
    const TOKEN = this._proxyToken;
    // 只挡住「网页」来源：远程 http(s) 页面不能读；app:// / capacitor:// / 本地回环放行
    const originBlocked = (req) => {
      const o = req.headers.origin;
      if (!o) return false; // <video> 等 no-cors 请求不带 Origin
      if (!/^https?:/i.test(o)) return false;
      return !/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(o);
    };
    const corsFor = (req) => (req.headers.origin
      ? { "Access-Control-Allow-Origin": String(req.headers.origin), Vary: "Origin" }
      : {});
    const deny = (res, code, why) => {
      try { res.writeHead(code, { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" }); res.end(why); } catch (e) { /* ignore */ }
    };
    const upstream = (target, range, cookie) => new Promise((resolve, reject) => {
      const t = new URL(target);
      const mod = t.protocol === "http:" ? httpMod : httpsMod;
      const ref = refererFor(t.hostname);
      const headers = { "User-Agent": UA, Referer: ref + "/", Origin: ref, Accept: "*/*" };
      if (range) headers.Range = range;
      // 网盘（d.pcs / api/streaming）认登录态：cookie 从 persist:vns-web 分区现取
      if (cookie) { headers.Cookie = cookie; headers["User-Agent"] = /pcs\.baidu\.com/i.test(t.hostname) ? "pan.baidu.com" : UA; }
      const upReq = mod.request({
        protocol: t.protocol, hostname: t.hostname, port: t.port || undefined,
        path: t.pathname + t.search, method: "GET", headers,
      }, (upRes) => resolve(upRes));
      upReq.on("error", reject);
      upReq.setTimeout(30000, () => upReq.destroy(new Error("upstream timeout")));
      upReq.end();
    });
    const server = httpMod.createServer(async (req, res) => {
      try {
        // 1) 只收 GET/HEAD
        if (req.method !== "GET" && req.method !== "HEAD" && !(req.method === "POST" && String(req.url || "").indexOf("/hls/put") === 0)) { deny(res, 405, "method not allowed"); return; }
        // 2) Host 必须是本机回环，挡 DNS rebinding
        const hostHdr = String(req.headers.host || "");
        const portNow = this._mediaProxyPort;
        if (hostHdr !== "127.0.0.1:" + portNow && hostHdr !== "localhost:" + portNow) { deny(res, 403, "bad host"); return; }
        // 3) Origin 只放行非网页来源
        if (originBlocked(req)) { deny(res, 403, "bad origin"); return; }
        const cors = corsFor(req);
        const u = new URL(req.url || "/", "http://127.0.0.1");

        // ---- 内嵌 PDF 阅读器静态资源：/pdfjs/<token>/<rel> ----
        const pdfRel = /^\/pdfjs\/([0-9a-f]{48})\/(.+)$/.exec(u.pathname || "");
        if (pdfRel) {
          if (pdfRel[1] !== TOKEN) { deny(res, 403, "bad token"); return; }
          const base = this._pdfjsDir || "";
          const rel = decodeURIComponent(pdfRel[2]);
          const file = base ? nodePath.join(base, rel) : "";
          const relCheck = base ? nodePath.relative(base, file) : "";
          if (!base || !file || !relCheck || relCheck.indexOf("..") === 0 || nodePath.isAbsolute(relCheck)) { deny(res, 404, "not found"); return; }
          let st = null;
          try { st = fsMod.statSync(file); } catch (e) { deny(res, 404, "not found"); return; }
          if (!st.isFile()) { deny(res, 404, "not found"); return; }
          const mime = /.html$/i.test(rel) ? "text/html; charset=utf-8"
            : /\.(mjs|js)$/i.test(rel) ? "text/javascript; charset=utf-8"
            : /\.css$/i.test(rel) ? "text/css; charset=utf-8"
            : /\.json$/i.test(rel) ? "application/json; charset=utf-8"
            : /\.svg$/i.test(rel) ? "image/svg+xml"
            : /\.wasm$/i.test(rel) ? "application/wasm"
            : /\.pfb$/i.test(rel) ? "font/otf"
            : "application/octet-stream";
          res.writeHead(200, { "Content-Type": mime, "Content-Length": String(st.size), "Cache-Control": "no-store", ...cors });
          if (req.method === "HEAD") { res.end(); return; }
          fsMod.createReadStream(file).pipe(res);
          return;
        }

        // ---- 以下两类都要求查询参数 t= 令牌 ----
        if (u.searchParams.get("t") !== TOKEN) { deny(res, 403, "bad token"); return; }

        // ---- 网盘 HLS：/hls/put 存一份页面里取到的播放列表；/hls?k= 再吐出来 ----
        // 播放列表的签名绑页面会话，服务端拿它不是 403 就是 errno -6；
        // 但页面里 fetch 一次是好的，所以让页面取文本、这里只做改写与分片代理（分片不需要 Cookie）。
        if (req.method === "POST" && u.pathname === "/hls/put") {
          if (u.searchParams.get("t") !== TOKEN) { deny(res, 403, "bad token"); return; }
          const chunks = [];
          for await (const c of req) chunks.push(c);
          let payload = null;
          try { payload = JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch (e) { payload = null; }
          if (!payload || typeof payload.text !== "string" || payload.text.indexOf("#EXTM3U") !== 0) { deny(res, 400, "bad playlist"); return; }
          const key = require("crypto").randomBytes(9).toString("hex");
          this._hlsStore = this._hlsStore || new Map();
          while (this._hlsStore.size > 24) { this._hlsStore.delete(this._hlsStore.keys().next().value); }
          this._hlsStore.set(key, { base: String(payload.base || ""), text: payload.text });
          res.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...cors });
          res.end(JSON.stringify({ key }));
          return;
        }
        const hlsKey = u.searchParams.get("k");
        if (hlsKey) {
          if (u.searchParams.get("t") !== TOKEN) { deny(res, 403, "bad token"); return; }
          const rec = this._hlsStore && this._hlsStore.get(hlsKey);
          if (!rec) { deny(res, 404, "playlist gone"); return; }
          const text = rewriteHlsPlaylist(rec.text, rec.base, (x) => `/hls?t=${TOKEN}&u=${encodeURIComponent(x)}`);
          res.writeHead(200, { "Content-Type": "application/vnd.apple.mpegurl; charset=utf-8", "Cache-Control": "no-store", ...cors });
          res.end(req.method === "HEAD" ? undefined : text);
          return;
        }

        // ---- 网盘 HLS：/hls?u=<m3u8 或分片地址> ----
        // 百度给的播放地址是 m3u8（分片在 baidupcs CDN 上，签名自带有效期），
        // 浏览器直连会被 CORS 挡、也带不了 Cookie，所以统一从这里代取；
        // 播放列表里的每个地址改写成再走一次本服务，hls.js 就只需连本机。
        const hlsTarget = u.searchParams.get("u");
        if (hlsTarget) {
          let th = null;
          try { th = new URL(hlsTarget); } catch (e) { deny(res, 400, "bad u"); return; }
          if (!allowed.test(th.hostname)) { deny(res, 403, "host not allowed"); return; }
          const cookie = /baidu/i.test(th.hostname) ? await this.baiduCookieHeader() : "";
          const upRes = await upstream(hlsTarget, req.headers.range, cookie);
          const chunks = [];
          for await (const c of upRes) chunks.push(c);
          const body = Buffer.concat(chunks);
          const out = { "Cache-Control": "no-store", ...cors };
          if (body.slice(0, 7).toString("utf8") === "#EXTM3U") {
            const owner = `/hls?t=${TOKEN}&u=`;
            const text = rewriteHlsPlaylist(body.toString("utf8"), hlsTarget, (u) => owner + encodeURIComponent(u));
            res.writeHead(200, { ...out, "Content-Type": "application/vnd.apple.mpegurl; charset=utf-8" });
            res.end(req.method === "HEAD" ? undefined : text);
            return;
          }
          if (upRes.statusCode >= 400) { deny(res, upRes.statusCode, body.toString("utf8").slice(0, 200) || "upstream error"); return; }
          if (upRes.headers["content-range"]) out["Content-Range"] = upRes.headers["content-range"];
          res.writeHead(upRes.statusCode || 200, {
            ...out,
            "Content-Type": upRes.headers["content-type"] || "application/octet-stream",
            "Content-Length": String(body.length),
            "Accept-Ranges": "bytes",
          });
          res.end(req.method === "HEAD" ? undefined : body);
          return;
        }

        // ---- 本地文件 ----
        const localPath = u.searchParams.get("p");
        if (localPath) {
          const key = String(localPath).toLowerCase();
          if (!this._localAllowed.has(key)) { deny(res, 403, "path not opened"); return; }
          let st = null;
          try { st = fsMod.statSync(localPath); } catch (e) { deny(res, 404, "not found"); return; }
          if (!st.isFile()) { deny(res, 400, "not a file"); return; }
          const total = st.size;
          let start = 0;
          let end = total - 1;
          let status = 200;
          const range = req.headers.range;
          if (range) {
            const m = /bytes=(\d*)-(\d*)/.exec(range);
            if (m) {
              if (m[1]) start = Number(m[1]);
              if (m[2]) end = Math.min(Number(m[2]), total - 1);
              if (!m[1] && m[2]) { start = Math.max(0, total - Number(m[2])); end = total - 1; }
              if (start > end) { res.writeHead(416, { "Content-Range": "bytes */" + total }); res.end(); return; }
              status = 206;
            }
          }
          const headers = {
            "Content-Type": mimeForPath(localPath),
            ...cors,
            "Accept-Ranges": "bytes",
            "Content-Length": String(end - start + 1),
            "Cache-Control": "no-store",
          };
          if (status === 206) headers["Content-Range"] = `bytes ${start}-${end}/${total}`;
          res.writeHead(status, headers);
          if (req.method === "HEAD") { res.end(); return; }
          const rs = fsMod.createReadStream(localPath, { start, end });
          rs.on("error", () => { try { res.destroy(); } catch (e) { /* ignore */ } });
          res.on("close", () => { try { rs.destroy(); } catch (e) { /* ignore */ } });
          rs.pipe(res);
          return;
        }

        // ---- 远端 CDN ----
        const target = u.searchParams.get("u") || "";
        if (!target) { deny(res, 400, "missing u"); return; }
        const t = new URL(target);
        if (!allowed.test(t.hostname)) { deny(res, 403, "host not allowed"); return; }
        const up = await upstream(target, req.headers.range);
        const out = {
          "Content-Type": up.headers["content-type"] || "video/mp4",
          "Accept-Ranges": "bytes",
          "Cache-Control": "no-store",
          ...cors,
        };
        if (up.headers["content-length"]) out["Content-Length"] = up.headers["content-length"];
        if (up.headers["content-range"]) out["Content-Range"] = up.headers["content-range"];
        res.writeHead(up.statusCode || 200, out);
        up.pipe(res);
        up.on("error", () => { try { res.destroy(); } catch (e) { /* ignore */ } });
        res.on("close", () => { try { up.destroy(); } catch (e) { /* ignore */ } });
      } catch (e) {
        deny(res, 502, "proxy error");
      }
    });
    this._mediaProxy = server;
    this._mediaProxyReady = new Promise((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", () => {
        this._mediaProxyPort = server.address().port;
        console.debug("[vns] 媒体服务已启动 127.0.0.1:" + this._mediaProxyPort);
        resolve();
      });
    });
    try { await this._mediaProxyReady; } catch (e) { this._mediaProxy = null; throw e; }
    try {
      this.register(() => {
        try { server.closeAllConnections?.(); } catch (e) { /* ignore */ }
        try { server.close(); } catch (e) { /* ignore */ }
        try { server.unref?.(); } catch (e) { /* ignore */ }
        this._mediaProxy = null;
        this._mediaProxyPort = 0;
      });
    } catch (e) { /* ignore */ }
    return this._mediaProxyPort;
  }

  /** 把 CDN 地址换成走本机代理的地址 */
  async mediaProxyUrl(raw) {
    if (!raw) return "";
    const port = await this.ensureMediaProxy();
    return "http://127.0.0.1:" + port + "/media?u=" + encodeURIComponent(raw) + "&t=" + this._proxyToken;
  }

  /** 磁盘上的任意音视频文件 → 本机 http 地址（file:// 与 app://local/ 在 Obsidian 里都会被拦） */
  async localMediaUrl(absPath) {
    const fs = nodeFs;
    let p = String(absPath || "").trim().replace(/^file:\/\/\/?/i, "");
    if (!p) throw new Error("没有路径");
    if (!nodePath.isAbsolute(p)) throw new Error("需要绝对路径，例如 D:\\视频\\a.mp4");
    const st = fs.statSync(p);
    if (!st.isFile()) throw new Error("不是一个文件");
    this._localAllowed = this._localAllowed || new Set();
    this._localAllowed.add(p.toLowerCase());
    const port = await this.ensureMediaProxy();
    return "http://127.0.0.1:" + port + "/local?p=" + encodeURIComponent(p) + "&t=" + this._proxyToken;
  }

  /**
   * 解 tar（数组 [{name, data}]）。pdfjs.pack 与 npm 的 .tgz 都能用，靠 rename 映射路径。
   */
  readTarEntries(tar, rename) {
    const out = [];
    let off = 0;
    while (off + 512 <= tar.length) {
      const header = tar.subarray(off, off + 512);
      let allZero = true;
      for (let i = 0; i < 512; i += 1) { if (header[i] !== 0) { allZero = false; break; } }
      if (allZero) break;
      const raw = header.subarray(0, 100).toString("utf8").replace(/\0.*$/, "");
      const sizeStr = header.subarray(124, 136).toString("ascii").replace(/\0.*$/, "").trim();
      const size = parseInt(sizeStr || "0", 8) || 0;
      const dataStart = off + 512;
      const name = rename ? rename(raw) : raw;
      if (name && !name.includes("..")) out.push({ name, data: tar.subarray(dataStart, dataStart + size) });
      off = dataStart + Math.ceil(size / 512) * 512;
    }
    return out;
  }

  /** 带超时的二进制下载 */
  async fetchBinary(url, timeoutMs) {
    let timer = null;
    try {
      const res = await Promise.race([
        requestUrl({ url, method: "GET", throw: false }),
        new Promise((_, rej) => { timer = setTimeout(() => rej(new Error("下载超时")), timeoutMs || 120000); }),
      ]);
      if (res.status >= 400) throw new Error(`HTTP ${res.status}`);
      if (res.arrayBuffer) return Buffer.from(res.arrayBuffer);
      return Buffer.from(String(res.text || ""), "utf8");
    } finally { if (timer) clearTimeout(timer); }
  }

  /**
   * 取 pdf.js 引擎包（gunzip 后的 tar）。
   * 顺序：内联（开发版）→ 插件目录里的 .pack → 设置里的地址 → npm 镜像。
   * 每一条来源都要过 PDFJS_FILES_SHA 校验，见 ensurePdfjsFiles。
   */
  async acquirePdfjsTar() {
    const fs = nodeFs;
    const zlib = require("zlib");
    const pluginDir = this.manifest.dir
      || nodePath.join(this.app.vault.adapter.basePath || "", this.app.vault.configDir, "plugins", this.manifest.id);

    // 1) 构建时内联的（VNS_EMBED_PDFJS=1）
    if (PDFJS_BUNDLE_B64 && PDFJS_BUNDLE_B64.indexOf("__PDFJS") !== 0) {
      return { tar: zlib.gunzipSync(Buffer.from(PDFJS_BUNDLE_B64, "base64")), rename: null, from: "内联" };
    }

    // 2) 插件目录里已经放好的包（deploy.mjs / release 压缩包都会带）
    for (const f of ["pdfjs.pack", "pdfjs-bundle.b64"]) {
      const p = nodePath.join(pluginDir, f);
      try {
        if (!fs.existsSync(p)) continue;
        const text = fs.readFileSync(p, "utf8").trim();
        if (!text) continue;
        return { tar: zlib.gunzipSync(Buffer.from(text, "base64")), rename: null, from: f };
      } catch (e) { /* 下一个来源 */ }
    }

    // 3) 设置里指定的地址（作者自己的 release 或自建镜像）
    const custom = String((this.settings && this.settings.pdfPackUrl) || "").trim();
    if (custom) {
      const buf = await this.fetchBinary(custom, 180000);
      const text = buf.toString("utf8").trim();
      const tar = /^[A-Za-z0-9+/=\s]+$/.test(text.slice(0, 200))
        ? zlib.gunzipSync(Buffer.from(text, "base64"))
        : zlib.gunzipSync(buf);
      return { tar, rename: null, from: "设置中的地址" };
    }

    // 4) npm 镜像上的 pdfjs-dist（tgz 里路径是 package/...，映射到我们的扁平布局）
    const mirrors = ["https://registry.npmmirror.com/", "https://registry.npmjs.org/"];
    let lastErr = null;
    for (const base of mirrors) {
      try {
        const buf = await this.fetchBinary(base + PDFJS_NPM_TARBALL, 180000);
        return { tar: zlib.gunzipSync(buf), rename: pdfjsNpmRename, from: base };
      } catch (e) { lastErr = e; }
    }
    throw new Error("拿不到 PDF 引擎包：" + ((lastErr && lastErr.message) || "所有来源都失败")
      + "。可以在设置里填「PDF 引擎包地址」，或把 pdfjs.pack 放进插件目录。");
  }

  /** 把引擎包解到「插件目录」，并逐个文件按 PDFJS_FILES_SHA 校验 */
  async ensurePdfjsFiles() {
    const fs = nodeFs;
    const crypto = require("crypto");
    const pluginDir = this.manifest.dir
      || nodePath.join(this.app.vault.adapter.basePath || "", this.app.vault.configDir, "plugins", this.manifest.id);
    const dir = nodePath.join(pluginDir, "pdfjs");
    const marker = nodePath.join(dir, ".ready");
    const want = PDFJS_FILES_SHA || {};
    const wantCount = Object.keys(want).length;
    this._pdfjsDir = dir;

    // 已经解好且抽查通过就直接用
    if (wantCount) {
      try {
        if (fs.existsSync(marker)) {
          const man = JSON.parse(fs.readFileSync(marker, "utf8"));
          if (man && man.v === PDFJS_PACK_VERSION && man.files) {
            this._pdfjsManifest = man.files;
            if (this.verifyPdfjsFile("pdf.min.mjs") && this.verifyPdfjsFile("pdf.worker.min.mjs")) return dir;
          }
        }
      } catch (e) { /* 重建 */ }
    }

    const pack = await this.acquirePdfjsTar();
    const entries = this.readTarEntries(pack.tar, pack.rename);
    const byName = new Map(entries.filter((e) => e.data.length).map((e) => [e.name, e.data]));

    const missing = [];
    const badHash = [];
    const files = {};
    fs.mkdirSync(dir, { recursive: true });
    for (const [name, hash] of Object.entries(want)) {
      const bytes = byName.get(name);
      if (!bytes) { missing.push(name); continue; }
      const got = crypto.createHash("sha256").update(bytes).digest("hex");
      if (got !== hash) { badHash.push(name); continue; }
      const target = nodePath.join(dir, name);
      fs.mkdirSync(nodePath.dirname(target), { recursive: true });
      fs.writeFileSync(target, bytes);
      files[name] = got;
    }
    if (missing.length || badHash.length) {
      throw new Error(`PDF 引擎包不完整（来源：${pack.from}）：缺 ${missing.length} 个、校验不过 ${badHash.length} 个`
        + (missing.length ? `，例如 ${missing.slice(0, 3).join("、")}` : ""));
    }
    fs.writeFileSync(marker, JSON.stringify({ v: PDFJS_PACK_VERSION, at: new Date().toISOString(), files }));
    this._pdfjsManifest = files;
    console.debug(`[vns] PDF 引擎已就绪：${Object.keys(files).length} 个文件（来源：${pack.from}）→ ${dir}`);
    return dir;
  }

  /** 校验解出来的文件没被替换后再执行/加载 */
  verifyPdfjsFile(rel) {
    const fs = nodeFs;
    const want = this._pdfjsManifest && this._pdfjsManifest[rel];
    if (!want) return false;
    try {
      const buf = fs.readFileSync(nodePath.join(this._pdfjsDir || "", rel));
      return require("crypto").createHash("sha256").update(buf).digest("hex") === want;
    } catch (e) { return false; }
  }

  /** 本机 pdf.js 静态资源根地址（令牌放在路径里，子资源相对路径自动继承） */
  async pdfAssetBase() {
    await this.ensurePdfjsFiles();
    const port = await this.ensureMediaProxy();
    return "http://127.0.0.1:" + port + "/pdfjs/" + this._proxyToken + "/";
  }

  /**
   * 在插件自己的渲染进程里加载 pdf.js（不走 webview，规避 Obsidian webview 里 canvas 不合成的问题）。
   * 动态 import 用 new Function 包一层，避免构建器把 import() 降级成 require()。
   * 因为要执行这个文件，加载前先比对解包时记录的 SHA-256：目录被替换过就直接拒绝。
   */
  async loadPdfjs(base) {
    if (this._pdfjsLib) return this._pdfjsLib;
    if (!this.verifyPdfjsFile("pdf.min.mjs")) throw new Error("PDF 引擎校验失败，已拒绝加载（可删掉插件目录下的 pdfjs 后重开）");
    // eslint-disable-next-line no-new-func
    const dynImport = new Function("u", "return import(u)");
    const mod = await dynImport(base + "pdf.min.mjs");
    try {
      const code = await (await fetch(base + "pdf.worker.min.mjs")).text();
      if (this._pdfWorkerUrl) { try { URL.revokeObjectURL(this._pdfWorkerUrl); } catch (e) { /* ignore */ } }
      const url = URL.createObjectURL(new Blob([code], { type: "text/javascript" }));
      this._pdfWorkerUrl = url;
      mod.GlobalWorkerOptions.workerSrc = url;
    } catch (e) {
      mod.GlobalWorkerOptions.workerSrc = base + "pdf.worker.min.mjs";
    }
    if (!document.querySelector("style[data-vns-pdfviewer]")) {
      try {
        const css = await (await fetch(base + "pdf_viewer.css")).text();
        const st = document.createElement("style");
        st.setAttribute("data-vns-pdfviewer", "1");
        st.textContent = css;
        document.head.appendChild(st);
      } catch (e) { /* 没有也能显示页面，只是不能选字 */ }
    }
    this._pdfjsLib = mod;
    return mod;
  }

  async loadPdfViewer(base) {
    if (this._pdfViewerMod) return this._pdfViewerMod;
    const dynImport = new Function("u", "return import(u)");
    this._pdfViewerMod = await dynImport(base + "pdf_viewer.mjs");
    return this._pdfViewerMod;
  }

  /** 系统文件对话框选磁盘上的音视频（拿不到 remote 时提示改用粘路径） */
  async pickLocalFileFromDisk(cb) {
    try {
      const electron = require("electron");
      const remote = electron.remote;
      if (!remote || !remote.dialog || typeof remote.dialog.showOpenDialog !== "function") {
        new Notice("拿不到系统文件对话框：把完整路径粘到播放器地址栏也行", 9000);
        return;
      }
      const res = await remote.dialog.showOpenDialog({
        title: "选择本地音视频文件",
        properties: ["openFile"],
        filters: [
          { name: "音视频", extensions: ["mp4", "mkv", "webm", "mov", "m4v", "avi", "mp3", "m4a", "flac", "wav", "ogg", "aac"] },
          { name: "文档", extensions: ["md", "markdown", "txt", "pdf", "epub", "doc", "docx", "rtf"] },
          { name: "全部文件", extensions: ["*"] },
        ],
      });
      if (!res || res.canceled || !res.filePaths || !res.filePaths.length) return;
      const p = res.filePaths[0];
      if (typeof cb === "function") cb({ isExternal: true, path: p, name: p.split(/[\\\\/]/).pop() || "本地文件" });
    } catch (e) {
      new Notice(`系统文件对话框不可用：${(e && e.message) || e}`, 9000);
    }
  }

  biliHeaders() {
    const headers = {
      "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130 Safari/537.36",
      Referer: "https://www.bilibili.com/",
    };
    const cookie = this.biliCookieHeader();
    if (cookie) headers.Cookie = cookie;
    return headers;
  }

  /* ---------- 抖音 & 分享短链 ---------- */

  douyinCookieHeader() { return String(this.settings.douyinCookieHeader || "").trim(); }

  douyinCookieInfo() {
    const header = this.douyinCookieHeader();
    if (!header) return "还没有 Cookie（打开一次抖音播放页会自动抓取）";
    const at = this.settings.douyinCookieAt ? new Date(this.settings.douyinCookieAt) : null;
    return `${Math.max(1, Math.round(header.length / 1024))} KB${at ? `，抓取于 ${at.toLocaleString()}` : ""}`;
  }

  /**
   * 解析 v.douyin.com / b23.tv 这类分享短链。
   * 抖音短链只有手机 UA 才停在 iesdouyin 分享落地页，页面里有 canonical / itemId。
   */
  async resolveShortLink(rawUrl) {
    // 防御到底：调用方可能直接把整段分享文案塞进来，先抠一遍 URL
    const key = extractUrl(String(rawUrl || "").trim());
    if (!key || !/^https?:\/\//i.test(key)) throw new Error("没认出可解析的链接，试试直接粘贴视频页链接");
    this.shortCache = this.shortCache || new Map();
    if (this.shortCache.has(key)) return this.shortCache.get(key);

    const res = await requestUrl({
      url: key, method: "GET", throw: false,
      headers: {
        "User-Agent": VNS_UA_MOBILE,
        "Accept-Language": "zh-CN,zh;q=0.9",
        Referer: "https://www.douyin.com/",
      },
    });
    const html = res.text || "";
    const pick = (re) => { const m = html.match(re); return m ? decodeEnt(m[1]).trim() : ""; };
    const canonical = pick(/<link[^>]+rel=["']canonical["'][^>]*href=["']([^"']+)["']/i) ||
      pick(/<meta[^>]+property=["']og:url["'][^>]*content=["']([^"']+)["']/i);

    let resolved = null;
    for (const candidate of [canonical, key]) {
      if (!candidate) continue;
      const l = detectLink(candidate);
      if (l.kind !== "short") { resolved = l; break; }
    }
    if (!resolved) {
      const idm = html.match(/\/video\/(\d{15,})/) || html.match(/"itemId"\s*:\s*"?(\d{15,})/) ||
        html.match(/\/share\/video\/(\d{15,})/) || html.match(/modal_id=(\d{15,})/);
      const bv = html.match(/bilibili\.com\/video\/(BV[0-9A-Za-z]{10})/);
      if (idm) resolved = { kind: "douyin", id: idm[1], url: `https://www.douyin.com/video/${idm[1]}` };
      else if (bv) resolved = { kind: "bilibili", id: bv[1], page: 1, url: `https://www.bilibili.com/video/${bv[1]}` };
    }
    if (!resolved) throw new Error("短链解析失败：可能已过期，直接粘贴视频页链接试试");

    resolved.url = resolved.url || key;
    resolved.shortUrl = key;
    this.shortCache.set(key, resolved);
    return resolved;
  }

  /** 统一入口：任意链接 → 识别结果（短链会自动展开） */
  /** yt-dlp 取元数据（抖音需要新鲜 Cookie） */
  async ytDlpJson(url, extraArgs = []) {
    const ytDlp = this.ytDlpCmd();
    if (!cp || !ytDlp) throw new Error("没有可用的 yt-dlp");
    const fs = nodeFs;
    const os = nodeOs;
    const pathApi = nodePath;
    const tmp = fs.mkdtempSync(pathApi.join(os.tmpdir(), "vns-meta-"));
    try {
      const args = ["--dump-single-json", "--skip-download", "--no-warnings", "--no-playlist",
        ...extraArgs, url];
      const out = await runProcess(this.ytDlpCmd(), args, tmp, 90 * 1000);
      const line = String(out).trim().split(/\r?\n/).filter(Boolean).pop() || "{}";
      return JSON.parse(line);
    } finally {
      try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) { /* ignore */ }
    }
  }

  /** 抖音元数据：yt-dlp + Cookie 为主，分享页 HTML 兜底 */
  async douyinMeta(link, fast = false) {
    const meta = { title: link.url, author: "", published: "", duration: 0, description: "", extra: "抖音" };
    const cookie = this.douyinCookieHeader();
    let ytErr = "";
    if (!fast) try {
      const j = await this.ytDlpJson(link.url, cookie ? ["--add-header", `Cookie: ${cookie}`] : []);
      meta.title = j.title || j.fulltitle || meta.title;
      meta.author = j.uploader || j.channel || j.creator || "";
      meta.duration = Math.round(j.duration || 0);
      meta.description = j.description || "";
      meta.thumb = j.thumbnail || "";
      meta.published = j.upload_date ? String(j.upload_date).replace(/(\d{4})(\d{2})(\d{2})/, "$1-$2-$3") : "";
      meta.stats = [j.like_count ? `点赞 ${j.like_count}` : "", j.comment_count ? `评论 ${j.comment_count}` : ""]
        .filter(Boolean).join(" ｜ ");
      if (!String(meta.title).trim() || /^https?:/i.test(meta.title)) throw new Error("yt-dlp 没给出标题");
      return meta;
    } catch (e) {
      ytErr = e.message;
      console.debug("[vns] 抖音 yt-dlp 元数据失败", ytErr);
    }
    try {
      const res = await requestUrl({
        url: link.url, method: "GET", throw: false,
        headers: { "User-Agent": VNS_UA_MOBILE, Referer: "https://www.douyin.com/" },
      });
      const html = res.text || "";
      const pick = (re) => { const m = html.match(re); return m ? decodeEnt(m[1]).trim() : ""; };
      meta.title = pick(/<meta[^>]+property=["']og:title["'][^>]*content=["']([^"']+)/i) ||
        pick(/<title[^>]*>([\s\S]*?)<\/title>/i) || meta.title;
      meta.description = pick(/<meta[^>]+(?:property|name)=["'](?:og:)?description["'][^>]*content=["']([^"']+)/i);
      meta.html = html;
    } catch (e) {
      meta.error = ytErr ? `${ytErr}；${e.message}` : e.message;
    }
    return meta;
  }

  /** 在任意容器里挂一个复用抖音分区的 webview */
  createDouyinWebview(container, url, kind) {
    const wv = document.createElement("webview");
    wv.setAttribute("partition", kind && kind !== "douyin" ? "persist:vns-web" : DOUYIN_PARTITION);
    wv.setAttribute("src", url);
    wv.setAttribute("webpreferences", "backgroundThrottling=false");
    // 默认 UA 里带 Electron/Obsidian，知乎等站点会当成非常用环境：
    // 表现为「手机号登录收不到验证码」「滑块验证过不去」。这里伪装成普通 Chrome。
    if (!kind || kind !== "douyin") wv.setAttribute("useragent", BROWSER_UA);
    wv.className = "vns-webview";
    wv.style.width = "100%";
    wv.style.height = "100%";
    container.appendChild(wv);
    return wv;
  }

  /** 读取 webview 里 <video> 的状态 + 页面上的标题/作者/互动数（抖音页面是 JS 渲染，DOM 里才有真数据） */
  async readDouyinState(wv) {
    if (!wv || typeof wv.executeJavaScript !== "function") return {};
    const js = `(() => {
      const v = (() => { const vids = Array.from(document.querySelectorAll('video')).filter((x) => x.videoWidth > 0 && x.videoHeight > 0).sort((a, b) => (b.videoWidth * b.videoHeight) - (a.videoWidth * a.videoHeight)); return vids[0] || document.querySelector('video'); })();
      const pick = (sel) => { const el = document.querySelector(sel); return el ? (el.innerText || el.textContent || '').trim() : ''; };
      const bodyText = ((document.body && document.body.innerText) || '').slice(0, 4000);
      return JSON.stringify({
        hasVideo: !!v,
        // 没有画面的 <video>（广告遮罩、加载失败后的占位）不能当播放地址：
        // 百度所有者视图里 <video src> 就是页面 URL 本身，误当直链会让时间戳全错
        src: v && v.videoWidth > 0 ? (v.currentSrc || v.src || '') : '',
        t: v ? v.currentTime : 0,
        dur: v && isFinite(v.duration) ? v.duration : 0,
        vw: v ? v.videoWidth : 0,
        vh: v ? v.videoHeight : 0,
        paused: v ? v.paused : true,
        title: document.title || '',
        href: location.href || '',
        notFound: /视频不存在|作品已删除|内容不可见|已下架/.test(bodyText),
        desc: pick('[data-e2e="video-desc"]') || pick('h1'),
        author: pick('[data-e2e="user-info"] a') || pick('[data-e2e="video-author"]') || pick('.author-name'),
        likes: pick('[data-e2e="like-count"]'),
        comments: pick('[data-e2e="comment-count"]'),
        collects: pick('[data-e2e="collect-count"]'),
        shares: pick('[data-e2e="share-count"]'),
        hasRouterData: !!window._ROUTER_DATA,
        mediaUrls: (performance.getEntriesByType('resource') || [])
          .map((e) => e.name)
          .filter((u) => /(\\.mp4|\\.m4s|\\.m3u8|douyinvod|bytecdn|byteoversea)/i.test(u))
          .slice(-12),
        routerPlay: (() => {
          try {
            const rd = window._ROUTER_DATA;
            if (!rd) return [];
            const found = (JSON.stringify(rd).match(/https?:\\/\\/[^" ]+/g) || []);
            const seen = Object.create(null);
            return found
              .filter((u) => /(douyinvod|bytecdn|byteoversea|aweme\\.com)/i.test(u))
              .filter((u) => /(\\.mp4|\\.m4s|\\.m3u8|media-video|media-audio)/i.test(u))
              .filter((u) => (seen[u] ? false : (seen[u] = 1)))
              .slice(0, 10);
          } catch (e) { return []; }
        })()
      });
    })()`;
    try {
      const raw = await wv.executeJavaScript(js, true);
      return JSON.parse(raw || "{}");
    } catch (e) {
      return {};
    }
  }

  /**
   * 从页面状态里挑一个能下载的媒体 URL。
   * 抖音网页播放器走 MSE，<video>.currentSrc 是 blob:，只能从资源时序里找真地址。
   */
  pickDouyinMedia(st) {
    // 页面自身会请求 CDN 占位片（uuu_265.mp4 之类，只有画面没音轨），一律不算播放地址
    const ok = (u) => !!u && isRealPlayUrl(u);
    const urls = ((st && st.mediaUrls) || []).filter(ok);
    const byExt = (re) => urls.filter((u) => re.test(u)).pop() || "";
    const m3u8 = byExt(/\.m3u8(\?|$)/i);
    if (m3u8) return m3u8;
    const mp4 = byExt(/\.mp4(\?|$)/i);
    if (mp4) return mp4;
    const cdn = byExt(/douyinvod|bytecdn|byteoversea/i);
    if (cdn) return cdn;
    // 兜底：页面自带的 _ROUTER_DATA（play_addr.url_list）里就是直链，视频没自动播放也能拿到
    const router = ((st && st.routerPlay) || []).filter(ok);
    const pick = (re) => router.filter((u) => re.test(u)).pop() || "";
    const rAudio = pick(/media-audio/i);
    if (rAudio) return rAudio;
    const rVideo = pick(/media-video|\.mp4(\?|$)|\.m4s(\?|$)/i);
    if (rVideo) return rVideo;
    const rAny = router.length ? router[router.length - 1] : "";
    if (rAny) return rAny;
    const src = (st && st.src) || "";
    return ok(src) ? src : "";
  }

  /** 从 webview 会话里抓抖音 Cookie（yt-dlp / 直链下载用） */
  async harvestDouyinCookies(wv) {
    let list = null;
    try {
      const wc = wv && typeof wv.getWebContents === "function" ? wv.getWebContents() : null;
      if (wc && wc.session && wc.session.cookies) {
        const all = await wc.session.cookies.get({});
        list = (all || []).filter((c) => String(c.domain || "").includes("douyin"));
      }
    } catch (e) {
      console.debug("[vns] webview Cookie 读取失败", e.message);
    }
    if (!list || !list.length) {
      try {
        const raw = await wv.executeJavaScript("document.cookie", true);
        list = String(raw || "").split(";").map((s) => {
          const i = s.indexOf("=");
          return i > 0 ? { name: s.slice(0, i).trim(), value: s.slice(i + 1).trim() } : null;
        }).filter(Boolean);
      } catch (e) { /* ignore */ }
    }
    const header = (list || []).map((c) => `${c.name}=${c.value}`).join("; ");
    if (header) {
      this.settings.douyinCookieHeader = header;
      this.settings.douyinCookieAt = Date.now();
      await this.saveSettings();
      console.debug("[vns] 抖音 Cookie 已抓取", list.length, "条");
    }
    return header;
  }

  /** 用独立小窗打开抖音页面，抓播放地址 + Cookie（生成笔记时用） */
  async captureDouyinMedia(link, opts = {}) {
    const modal = new DouyinCaptureModal(this.app, this, link, opts);
    return new Promise((resolve) => { modal.onDone = resolve; modal.open(); });
  }

  /** 只为拿 Cookie：打开抖音首页，抓完即关 */
  async probeDouyinCookies(url) {
    return this.captureDouyinMedia(
      { kind: "douyin", id: "", url: url || "https://www.douyin.com/" },
      { cookieOnly: true },
    );
  }

  async applyBiliCookies() {    const cookies = this.settings.biliCookies || {};
    if (!Object.keys(cookies).length) return false;
    try {
      const electron = require("electron");
      const session = electron.remote && electron.remote.session ? electron.remote.session.defaultSession : electron.session && electron.session.defaultSession;
      if (!session) return false;
      for (const [name, value] of Object.entries(cookies)) {
        await session.cookies.set({
          url: "https://www.bilibili.com/", domain: ".bilibili.com", path: "/",
          name, value: String(value), secure: true,
        });
      }
      return true;
    } catch (e) {
      console.debug("[vns] 写入 B站 Cookie 失败", e);
      return false;
    }
  }

  async refreshBiliUser() {
    if (!this.hasBiliLogin()) return null;
    try {
      const res = await this.requestJson("https://api.bilibili.com/x/web-interface/nav", this.biliHeaders());
      if (res.code === 0 && res.data && res.data.isLogin) {
        this.settings.biliUser = { mid: res.data.mid || "", uname: res.data.uname || "" };
        await this.saveSettings();
        return this.settings.biliUser;
      }
    } catch (e) { console.debug("[vns] 获取 B站用户失败", e); }
    return null;
  }

  async clearBiliLogin() {
    const cookies = this.settings.biliCookies || {};
    try {
      const electron = require("electron");
      const session = electron.remote && electron.remote.session ? electron.remote.session.defaultSession : electron.session && electron.session.defaultSession;
      if (session) {
        for (const name of Object.keys(cookies)) {
          try { await session.cookies.remove("https://www.bilibili.com/", name); } catch (e) { /* ignore */ }
        }
      }
    } catch (e) { /* ignore */ }
    this.settings.biliCookies = {};
    this.settings.biliUser = null;
    await this.saveSettings();
  }

  async requestJson(url, headers) {
    await hostThrottle(url);   // 同一主机最小间隔 350ms，批量时不会把接口打成刷子
    const res = await requestUrl({ url, method: "GET", throw: false, headers: headers || {} });
    const text = res.text || (res.json ? JSON.stringify(res.json) : "");
    if (res.status >= 400) throw new Error(`HTTP ${res.status} @ ${url.slice(0, 80)}: ${String(text).slice(0, 160)}`);
    try {
      return res.json || JSON.parse(text || "{}");
    } catch (e) {
      throw new Error(`返回不是 JSON @ ${url.slice(0, 80)}: ${String(text).slice(0, 160)}`);
    }
  }

  /** 取网页用的真实浏览器 UA：原来带 "Obsidian" 会被知乎/CSDN/掘金等直接判成非浏览器 */
  async cookiesFor(url) {
    try {
      const electron = require("electron");
      const remote = electron.remote;
      const fromPart = (remote && remote.session && remote.session.fromPartition)
        ? remote.session.fromPartition(WEB_PARTITION)
        : null;
      let list = [];
      if (fromPart && fromPart.cookies) {
        // 网页在 persist:vns-web 分区里登录，登录态就在这个分区
        list = await raceTimeout(fromPart.cookies.get({ url }), 1500, []);
      }
      if (!list.length && remote && typeof remote.getCurrentWebContents === "function") {
        const wc = remote.getCurrentWebContents();
        if (wc && wc.session && wc.session.cookies) list = await raceTimeout(wc.session.cookies.get({ url }), 1500, []);
      }
      return (list || []).map((c) => `${c.name}=${c.value}`).join("; ");
    } catch (e) { return ""; }
  }

  /**
   * 抓网页 HTML：带真实浏览器 UA、Accept 系列与目标站点 cookie。
   * 仍然拿不到正文时由调用方退回 fetchHtmlViaWebview（走带登录态的 webview）。
   */
  async requestHtml(url) {
    const cookie = await this.cookiesFor(url);
    const res = await raceTimeout(requestUrl({
      url, method: "GET", throw: false,
      headers: {
        "User-Agent": BROWSER_UA,
        Referer: url,
        Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
        "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.8",
        "Cache-Control": "no-cache",
        ...(cookie ? { Cookie: cookie } : {}),
      },
    }), 20000, null);
    if (!res) throw new Error("网页请求超时（20s）");
    if (res.status >= 400) throw new Error(`HTTP ${res.status}`);
    return res.text || "";
  }

  /**
   * 用隐藏 webview 渲染一次网页再取 outerHTML。
   * 走 persist:vns-web 分区，所以阅读视图里登录过的站点这里直接带上登录态；
   * JS 渲染的正文、Cloudflare 挑战也都在这一步自然解决。
   */
  async fetchHtmlViaWebview(url, timeoutMs) {
    if (typeof document === "undefined") throw new Error("当前环境不能渲染网页");
    const budget = Math.max(6000, Number(timeoutMs) || 12000);
    // 关键：executeJavaScript 在 webview 还没接上 guest page 时可能**永不 settle**。
    // 所以每次调用都要单独限时，并且整体超时用独立的定时器，不能串在 await 链上。
    const withTimeout = (p, ms) => Promise.race([
      p,
      new Promise((resolve) => setTimeout(() => resolve(null), ms)),
    ]);
    const box = document.createElement("div");
    box.className = "vns-hidden-wv";
    document.body.appendChild(box);
    const wv = document.createElement("webview");
    wv.setAttribute("partition", WEB_PARTITION);
    wv.setAttribute("webpreferences", "backgroundThrottling=false");
    wv.setAttribute("useragent", BROWSER_UA);
    wv.style.width = "100%";
    wv.style.height = "100%";
    box.appendChild(wv);
    try {
      await new Promise((resolve) => {
        let last = -1;
        let same = 0;
        let finished = false;
        let hardStop = null;
        const done = () => {
          if (finished) return;
          finished = true;
          if (hardStop) clearTimeout(hardStop);
          resolve();
        };
        hardStop = setTimeout(done, budget);   // 硬兜底，和任何一次调用是否返回无关
        const tick = async () => {
          if (finished) return;
          const len = await withTimeout(
            wv.executeJavaScript("document.body ? document.body.innerText.length : -1").catch(() => -1),
            1500,
          );
          if (finished) return;
          if (typeof len === "number" && len > 200) {
            if (len === last) same += 1; else same = 0;
            last = len;
            if (same >= 2) { done(); return; }
          }
          setTimeout(tick, 350);
        };
        setTimeout(tick, 500);
        try { wv.setAttribute("src", url); } catch (e) { done(); }
      });
      const html = await withTimeout(
        wv.executeJavaScript("document.documentElement ? document.documentElement.outerHTML : ''").catch(() => ""),
        3000,
      );
      return typeof html === "string" ? html : "";
    } finally {
      try { wv.remove(); } catch (e) { /* ignore */ }
      try { box.remove(); } catch (e) { /* ignore */ }
    }
  }

  async fetchMeta(link) {
    const meta = { title: link.url, author: "", published: "", duration: 0, description: "", extra: "" };
    try {
      if (link.kind === "bilibili") {
        const j = await this.requestJson(`https://api.bilibili.com/x/web-interface/view?bvid=${link.id}`, this.biliHeaders());
        const d = j.data || {};
        meta.title = d.title || meta.title;
        meta.author = (d.owner && d.owner.name) || "";
        meta.duration = d.duration || 0;
        meta.published = d.pubdate ? new Date(d.pubdate * 1000).toISOString().slice(0, 10) : "";
        meta.description = d.desc || "";
        if (link.page > 1 && d.pages && d.pages[link.page - 1]) {
          meta.extra = d.pages[link.page - 1].part || "";
        }
        if (d.pages && d.pages.length > 1) {
          meta.pages = d.pages.map((p, i) => `${i + 1}. ${p.part || `P${i + 1}`}`);
        }
        if (d.stat) {
          meta.stats = `播放 ${d.stat.view || 0} ｜ 点赞 ${d.stat.like || 0} ｜ 弹幕 ${d.stat.danmaku || 0}`;
        }
        if (Array.isArray(d.tags) && d.tags.length) meta.tagList = d.tags;
        return meta;
      }
      if (link.kind === "youtube") {
        const j = await this.requestJson(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(link.url)}`);
        meta.title = j.title || meta.title;
        meta.author = j.author_name || "";
        return meta;
      }
      if (link.kind === "douyin") return await this.douyinMeta(link, true);
      if (link.kind === "netdisk") {
        // 网盘分享页是 JS 文件列表：抓 HTML 只有「请输入提取码」空壳，别浪费一次请求，
        // 标题用站点名占位，真正的分享名由内嵌浏览器加载后回填（见 installNetdiskAssist）
        meta.title = `${netdiskSite(link.url)}分享`;
        if (link.pwd) meta.extra = `提取码：${link.pwd}`;
        return meta;
      }
      if (link.kind === "weixin" || link.kind === "web" || link.kind === "short") {
        let html = await this.requestHtml(link.url);
        // 拿到的像登录墙 / 纯 JS 渲染的空壳：改用带登录态的 webview 再渲染一次
        if (looksLikeLoginWall(html)) {
          try {
            const viaWv = await this.fetchHtmlViaWebview(link.url);
            if (viaWv && !looksLikeLoginWall(viaWv)) {
              html = viaWv;
              meta.fetchedVia = "webview";
            } else if (viaWv) {
              html = viaWv;
              meta.walled = true;
            }
          } catch (e) {
            meta.fetchError = (e && e.message) || String(e);
          }
        }
        if (!meta.fetchedVia && looksLikeLoginWall(html)) meta.walled = true;
        const pick = (re) => { const m = html.match(re); return m ? decodeEnt(m[1]).trim() : ""; };
        meta.title = pick(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)/i) ||
          pick(/<meta[^>]+name=["']twitter:title["'][^>]+content=["']([^"']+)/i) ||
          pick(/<title[^>]*>([\s\S]*?)<\/title>/i) || meta.title;
        const amF = extractArticleMeta(html);
        if (amF.title) meta.title = amF.title;
        meta.author = amF.author || pick(/<meta[^>]+property=["']og:site_name["'][^>]+content=["']([^"']+)/i);
        if (amF.published) meta.published = String(amF.published).slice(0, 10);
        meta.description = pick(/<meta[^>]+(?:property|name)=["'](?:og:)?description["'][^>]+content=["']([^"']+)/i);
        meta.html = html;
        const code = html.match(/(?:提取码|密码|pwd|password)\s*[:：=]?\s*([0-9a-zA-Z]{4})/i);
        if (code) meta.extra = `提取码：${code[1]}`;
      }
    } catch (e) {
      meta.error = e.message;
    }
    return meta;
  }

  /* ---------- B站 直链播放 ---------- */

  /**
   * 通过 playurl API 解析 B站 视频直链。
   * 优先 DASH（画质最高，音视频分离），拿不到时退回 durl 单文件 MP4。
   */
  async resolveBiliStream(link, preferQn) {
    const cid = link.cid || await (async () => {
      const j = await this.requestJson(`https://api.bilibili.com/x/web-interface/view?bvid=${link.id}`, this.biliHeaders());
      return j && j.data ? j.data.cid : null;
    })();
    if (!cid) throw new Error("拿不到 cid，无法解析直链");
    link.cid = cid;

    const qn = preferQn || 80;
    const buildUrl = (fnval, useQn) =>
      `https://api.bilibili.com/x/player/playurl?bvid=${link.id}&cid=${cid}`
      + `${link.page > 1 ? `&page=${link.page}` : ""}`
      + `&qn=${useQn}&fnval=${fnval}&fourk=1&high_quality=1`;

    let dash = null;
    let dashMeta = null;
    try {
      const j = await this.requestJson(buildUrl(4048, qn), this.biliHeaders());
      if (j.code === 0 && j.data && j.data.dash && Array.isArray(j.data.dash.video) && j.data.dash.video.length) {
        dash = j.data.dash;   // video / audio / duration / quality 都在 dash 里
        dashMeta = j.data;    // accept_quality / accept_description 在 data 层
      }
    } catch (e) { console.debug("[vns] DASH 解析失败", e.message); }

    if (dash) {
      // 优先 avc1（兼容性最好，Electron 能直接解），同画质下取码率最高的
      const byQn = new Map();
      for (const v of dash.video) {
        const prev = byQn.get(v.id);
        const isAvc = /^avc1/i.test(v.codecs || "");
        const prevAvc = prev && /^avc1/i.test(prev.codecs || "");
        if (!prev || (isAvc && !prevAvc) || (isAvc === prevAvc && (v.bandwidth || 0) > (prev.bandwidth || 0))) {
          byQn.set(v.id, v);
        }
      }
      // 画质选项：以 accept_quality + accept_description 为准（含当前账号不可用的档位，标灰）
      const available = new Set([...byQn.keys()]);
      const descs = (dashMeta && dashMeta.accept_description) || [];
      const acq = (dashMeta && dashMeta.accept_quality) || [];
      const qualities = acq.map((q, i) => ({
        qn: q,
        label: descs[i] || biliQualityLabel(q),
        available: available.has(q),
      }));
      if (!qualities.length) {
        for (const [q] of byQn) qualities.push({ qn: q, label: biliQualityLabel(q), available: true });
      }
      return {
        mode: "dash", dash, streams: byQn,
        qualities: qualities.sort((a, b) => b.qn - a.qn),
        accept: acq,
        current: dash.quality,
        duration: dash.duration || 0,
      };
    }

    const j2 = await this.requestJson(buildUrl(0, qn), this.biliHeaders());
    if (j2.code !== 0 || !j2.data || !j2.data.durl || !j2.data.durl.length) {
      throw new Error(j2.message || "playurl 没有返回可播放流");
    }
    const durl = j2.data.durl;
    return {
      mode: "durl",
      durl,
      qualities: (j2.data.support_formats || []).map((f) => ({ qn: f.quality, label: f.new_description || biliQualityLabel(f.quality) }))
        .sort((a, b) => b.qn - a.qn),
      accept: j2.data.accept_quality || [],
      current: j2.data.quality,
      duration: durl.reduce((s, d) => s + (d.length || 0), 0),
    };
  }

  /** 从已解析的 DASH 结果里挑出目标画质的音视频流地址 */
  pickDashStream(stream, wantedQn) {
    const dash = stream.dash || {};
    const streams = stream.streams || new Map();
    const audios = (dash.audio || []).slice().sort((a, b) => (b.bandwidth || 0) - (a.bandwidth || 0));
    let video = streams.get(wantedQn);
    if (!video) {
      // 目标画质不可用 → 降级到有流的最低档
      const keys = [...streams.keys()].sort((a, b) => b - a);
      video = keys.length ? streams.get(keys[0]) : null;
    }
    const audio = audios[0];
    return {
      videoUrl: video ? (video.baseUrl || video.base_url) : "",
      audioUrl: audio ? (audio.baseUrl || audio.base_url) : "",
      width: video ? video.width : 0,
      height: video ? video.height : 0,
      qn: video ? video.id : 0,
    };
  }

  async fetchTranscript(link) {
    if (!cp || !this.ytDlpCmd()) return [];
    if (!["bilibili", "youtube", "douyin", "direct"].includes(link.kind)) return [];
    const os = nodeOs;
    const pathApi = nodePath;
    const fs = nodeFs;
    const tmp = fs.mkdtempSync(pathApi.join(os.tmpdir(), "vns-"));
    try {
      const args = [
        "--skip-download", "--write-subs", "--write-auto-subs",
        "--sub-langs", this.settings.subsLangs || "zh-Hans,zh,en",
        "--sub-format", "vtt", "--no-playlist", "--no-warnings",
      ];
      if (link.kind === "bilibili" && this.biliCookieHeader()) args.push("--add-header", `Cookie: ${this.biliCookieHeader()}`);
      if (link.kind === "douyin") {
        if (link.mediaUrl) return []; // 抖音没有平台字幕，直链在 localTranscript 里直接转录
        if (this.douyinCookieHeader()) args.push("--add-header", `Cookie: ${this.douyinCookieHeader()}`);
      }
      args.push("-o", pathApi.join(tmp, "sub.%(ext)s"), link.url);
      // 必须给超时：yt-dlp 在网络卡住时会一直挂着，调用方（生成笔记）就会永远等下去
      await runProcess(this.ytDlpCmd(), args, tmp, 90 * 1000);
      const files = fs.readdirSync(tmp).filter((f) => f.endsWith(".vtt"));
      if (!files.length) return [];
      const raw = fs.readFileSync(pathApi.join(tmp, files[0]), "utf8");
      return mergeLines(parseVtt(raw));
    } catch (e) {
      console.debug("[vns] 字幕获取失败", e.message);
      return [];
    } finally {
      try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) { /* ignore */ }
    }
  }

  /* ---------- 常驻转录 worker：模型只加载一次，省掉每次 10–35 秒 ---------- */

  /** 拉起（或复用）常驻 worker；拿不到 Python 就返回 null，调用方退回一次性进程 */
  async ensureAsrWorker() {
    if (this._asrWorker && !this._asrWorker.dead) return this._asrWorker;
    if (!cp || !nodeFs) return null;
    if (this.settings.asrWorker === false) return null;
    const bin = (this.pythonCandidates() || [])[0];
    if (!bin) return null;
    const script = this.ensureBridgeFile() || this.bridgePath;
    const useFile = !!(script && nodeFs.existsSync(script));
    if (!useFile && !this.bridgePath) return null;
    const args = useFile
      ? [script, "--serve"]
      : ["-c", Buffer.from(ASR_BRIDGE_B64, "base64").toString("utf8"), "--serve"];
    const cwd = useFile ? nodePath.dirname(script) : nodeOs.tmpdir();
    let proc = null;
    try { proc = cp.spawn(bin, args, { cwd, windowsHide: true }); } catch (e) { return null; }
    const w = { proc, buf: "", waiters: new Map(), seq: 0, dead: false };
    LIVE_PROCS.add(proc);
    proc.stdout.setEncoding("utf8");
    proc.stdout.on("data", (d) => {
      w.buf += d;
      let i = w.buf.indexOf("\n");
      while (i >= 0) {
        const line = w.buf.slice(0, i).trim();
        w.buf = w.buf.slice(i + 1);
        i = w.buf.indexOf("\n");
        if (!line) continue;
        let msg = null;
        try { msg = JSON.parse(line); } catch (e) { continue; }
        const waiter = w.waiters.get(msg.id);
        if (waiter) { w.waiters.delete(msg.id); clearTimeout(waiter.timer); waiter.resolve(msg); }
      }
    });
    // stderr 必须消费，不然管道写满会把子进程卡住
    proc.stderr.setEncoding("utf8");
    proc.stderr.on("data", (d) => { console.debug("[vns][asr-worker]", String(d).trim().slice(0, 300)); });
    const bury = () => {
      w.dead = true;
      LIVE_PROCS.delete(proc);
      for (const [, waiter] of w.waiters) { clearTimeout(waiter.timer); waiter.reject(new Error("worker 已退出")); }
      w.waiters.clear();
      if (this._asrWorker === w) this._asrWorker = null;
    };
    proc.on("close", bury);
    proc.on("error", bury);
    this._asrWorker = w;
    console.debug("[vns] 常驻转录 worker 已启动:", bin);
    return w;
  }

  /** 往 worker 发一条请求（串行）；失败返回 null 让调用方走一次性进程 */
  async asrWorkerCall(req, timeoutMs) {
    const w = await this.ensureAsrWorker().catch(() => null);
    if (!w) return null;
    return new Promise((resolve) => {
      const id = ++w.seq;
      const timer = setTimeout(() => {
        w.waiters.delete(id);
        // 超时就整个重启，避免半死状态一直卡着
        this.stopAsrWorker();
        resolve(null);
      }, timeoutMs || 30 * 60 * 1000);
      w.waiters.set(id, { resolve, reject: () => resolve(null), timer });
      try { w.proc.stdin.write(JSON.stringify(Object.assign({ id }, req)) + "\n"); }
      catch (e) { clearTimeout(timer); w.waiters.delete(id); resolve(null); }
    });
  }

  stopAsrWorker() {
    const w = this._asrWorker;
    if (!w) return;
    this._asrWorker = null;
    try { w.proc.stdin.write(JSON.stringify({ cmd: "quit" }) + "\n"); } catch (e) { /* ignore */ }
    setTimeout(() => { try { w.proc.kill(); } catch (e) { /* ignore */ } }, 1500);
  }

  /** 空闲 10 分钟就把 worker 收掉：large-v3 常驻要占 2–3 GB 显存 */
  touchAsrWorkerIdle() {
    if (this._asrIdleTimer) clearTimeout(this._asrIdleTimer);
    this._asrIdleTimer = setTimeout(() => { this.stopAsrWorker(); }, 10 * 60 * 1000);
  }

  /** 转录结果统一处理（一次性进程与常驻 worker 共用） */
  async finishAsrPayload(parsed, link, onProgress, quiet) {
    this.settings.lastAsrError = "";
    await this.saveSettings();
    // 第三项是「置信度低」标记（asr_bridge.py 给的），校对时只送这类段；老版脚本没有这一项就当 1
    const segs = (parsed.segments || []).map((x) => [Number(x[0]), String(x[1]), x.length > 2 ? Number(x[2]) : 1]);
    // VAD 预检判定没人声：桥接层连识别模型都没加载，比转完再看文本准得多
    if (parsed.no_speech) {
      const speech = Number(parsed.speech_seconds) || 0;
      this.settings.lastAsrError = `这个视频基本没有人声（${Math.round(Number(parsed.duration) || 0)}s 里只测到 ${speech.toFixed(1)}s 人声）`
        + "，内容多半在画面里";
      await this.saveSettings();
      if (!quiet) new Notice(this.settings.lastAsrError, 8000);
      return [];
    }
    if (!segs.length) {
      this.settings.lastAsrError = `识别到 0 段语音（语言检测 ${parsed.language || "?"}），这个视频大概率没人声/只有配乐`;
      await this.saveSettings();
      if (!quiet) new Notice(this.settings.lastAsrError, 8000);
      return [];
    }
    if (transcriptLooksBad(segs, link && link.duration)) {
      const chars = segs.reduce((n, r) => n + String(r[1] || "").length, 0);
      // 把模型实际「听到」的第一句带上：纯音乐视频里 whisper 常编出一句无关的话，
      // 光说「结果异常」用户没法判断到底是环境坏了还是视频没人声
      const sample = String((segs[0] && segs[0][1]) || "").slice(0, 40);
      throw new Error(`这个视频基本没有人声（${segs.length} 段 / 共 ${chars} 字${sample ? `，只听到「${sample}」` : ""}）`
        + "——多半只有背景音乐，内容在画面里。请改用画面笔记 / 字幕转写");
    }
    console.debug(`[vns] 转录完成 ${segs.length} 段（${parsed.device || "?"} / ${parsed.model || "?"} / 低置信 ${parsed.lowconf || 0}）`);
    this.settings.lastAsrDevice = parsed.device || "";
    this.settings.lastAsrModel = parsed.model || "";
    this.settings.lastAsrLowconf = Number(parsed.lowconf) || 0;
    if (this.settings.asrProofread !== false && this.hasLlm()) {
      try {
        const lowN = segs.filter((x) => x[2] === 1).length;
        new Notice(`转录完成（${parsed.device === "cuda" ? "GPU" : "CPU"}，${segs.length} 段），正在校对错别字（${this.settings.asrProofreadAll === true ? "全部" : `${lowN} 段拿不准`}）…`, 5000);
        return (await this.proofreadTranscript(segs, onProgress)).map(([t, s]) => [t, s]);
      } catch (e) {
        console.debug("[vns] 转录校对跳过", e);
      }
    }
    // 置信度标记只在本次转录内用，存进面板 / 笔记的逐字稿回到两列
    return segs.map(([t, s]) => [t, s]);
  }

  async localTranscript(link, onProgress, opts) {
    const quiet = !!(opts && opts.quiet);
    if (!cp || !this.settings.asrEnabled) {
      this.settings.lastAsrError = "本地转录开关没打开";
      return [];
    }
    const fs = nodeFs;
    const script = this.ensureBridgeFile() || this.bridgePath;
    const hasFile = !!(script && fs.existsSync(script));
    const embeddedSource = Buffer.from(ASR_BRIDGE_B64, "base64").toString("utf8");
    const workDir = hasFile ? nodePath.dirname(script) : nodeOs.tmpdir();
    const askModel = String(this.settings.asrModel || "small").trim() || "small";
    // 本地已下载就直接喂目录给 faster-whisper，省掉每次联网校验权重
    const modelArg = this.localModelDirReady(askModel) ? this.localModelDir(askModel) : askModel;
    let lastErr = "";

    // ① 先走常驻 worker：模型已经加载好，第二次起省掉 10–35 秒
    const workerReq = {
      cmd: "transcribe", url: link.url, model: modelArg, beam: 5,
      language: this.settings.asrLanguage || "",
      device: this.settings.asrDevice || "auto",
      prompt: String(this.settings.asrGlossary || "").trim(),
      ytdlp: this.ytDlpCmd(),
    };
    if (link.mediaUrl) {
      workerReq.media_url = link.mediaUrl;
      workerReq.referer = link.kind === "douyin" ? "https://www.douyin.com/" : link.url;
    } else if (link.kind === "bilibili" && this.biliCookieHeader()) {
      workerReq.cookie = this.biliCookieHeader();
    } else if (link.kind === "douyin" && this.douyinCookieHeader()) {
      workerReq.cookie = this.douyinCookieHeader();
    }
    const viaWorker = await this.asrWorkerCall(workerReq, 30 * 60 * 1000);
    if (viaWorker && !viaWorker.error) {
      this.touchAsrWorkerIdle();
      try {
        return await this.finishAsrPayload(viaWorker, link, onProgress, quiet);
      } catch (e) {
        lastErr = `worker → ${e.message}`;
        console.debug("[vns] 常驻 worker 转录失败", lastErr);
      }
    } else if (viaWorker && viaWorker.error) {
      lastErr = `worker → ${viaWorker.error}`;
      console.debug("[vns] 常驻 worker 报错，改用一次性进程", viaWorker.error);
    }

    for (const bin of this.pythonCandidates()) {
      try {
        const bridgeArgs = hasFile ? [script] : ["-c", embeddedSource];
        bridgeArgs.push(
          "--url", link.url,
          "--model", modelArg,
          "--language", this.settings.asrLanguage || "",
          "--ytdlp", this.ytDlpCmd(),
        );
        if (this.settings.asrDevice) bridgeArgs.push("--device", this.settings.asrDevice);
        const gl = String(this.settings.asrGlossary || "").trim();
        if (gl) bridgeArgs.push("--prompt", gl);
        if (link.mediaUrl) {
          bridgeArgs.push("--media-url", link.mediaUrl);
          bridgeArgs.push("--referer", link.kind === "douyin" ? "https://www.douyin.com/" : link.url);
        } else if (link.kind === "bilibili" && this.biliCookieHeader()) {
          bridgeArgs.push("--cookie", this.biliCookieHeader());
        } else if (link.kind === "douyin" && this.douyinCookieHeader()) {
          bridgeArgs.push("--cookie", this.douyinCookieHeader());
        }
        const out = await runProcess(bin, bridgeArgs, workDir, 30 * 60 * 1000);
        const line = String(out).trim().split(/\r?\n/).filter(Boolean).pop() || "{}";
        const parsed = JSON.parse(line);
        if (parsed.error) throw new Error(parsed.error);
        return await this.finishAsrPayload(parsed, link, onProgress, quiet);
      } catch (e) {
        lastErr = `${bin} → ${e.message}`;
        console.debug("[vns] 本地转录尝试失败", lastErr);
        if (!/ENOENT|not found|不是内部或外部命令/i.test(e.message)) break;
      }
    }
    // 抖音直链要么是 CDN 占位片（有画面没音轨），要么已经过期：重新解析一次，换候选再试
    if (link && link.kind === "douyin" && link.id && !link._vnsRetried
      && /does not contain any stream|没有音轨|占位|403|404|Forbidden|timed out|下载的文件太小/i.test(lastErr)) {
      link._vnsRetried = true;
      try {
        const fresh = await this.resolveDouyinPlay(link.id);
        const cands = ((fresh && fresh.urls) || [])
          .filter((u) => isRealPlayUrl(u) && u !== link.mediaUrl).slice(0, 3);
        if (cands.length) {
          new Notice(`这条视频的直链像占位片或已过期，重新解析后再试（${cands.length} 条候选）…`, 5000);
          for (const u of cands) {
            link.mediaUrl = u;
            const got = await this.localTranscript(link);
            if (got && got.length) return got;
          }
        }
      } catch (e) {
        console.debug("[vns] 直链重解析失败", e && e.message);
      }
    }
    this.settings.lastAsrError = lastErr;
    await this.saveSettings();
    // quiet：自动挑路时由调用方决定下一步（改走画面/字幕），这里不要先弹一条红字吓人
    if (!quiet) new Notice(`本地转录失败：${lastErr}`, 10000);
    return [];
  }

  /* ---------- 模型能力 ---------- */
  async summarize(meta, text, opts) {
    opts = opts || {};
    const body = String(text || "");
    // ⑤ 摘要缓存：同一份转录 + 同一个模板 + 同一个模型，生成过一次就直接复用，不重跑 map+reduce
    const cacheKey = summaryCacheKey(this.settings, meta, body, opts);
    const cached = this.settings.summaryCache && this.settings.summaryCache[cacheKey];
    if (cached && !opts.noCache) {
      const age = Date.now() - (cached.at || 0);
      if (age < 7 * 24 * 3600 * 1000) return cached.summary;
      delete this.settings.summaryCache[cacheKey];
    }
    if (this.settings.deepNotes !== false && body.trim()) {
      try {
        const out = await this.summarizeDeep(meta, body, opts);
        this.rememberSummary(cacheKey, out);
        return out;
      } catch (e) {
        console.debug("[vns] 深度笔记失败，回退简版", e);
      }
    }
    const head = `标题：${meta.title}\n来源：${meta.author || "未知"}\n\n正文/转录：\n${text.slice(0, 20000)}`;
    const ask = opts.withTimestamps
      ? `\n\n转录每行前面的 [mm:ss] 是真实时间。请输出两节：\n## 概要\n3-5 句，说清这个视频到底讲了什么（主题、结论、能解决什么问题），让人不看视频也能明白。\n## 要点\n5-8 条，每条 1-2 句，具体到观点/步骤/数字/结论，禁止写「介绍了…」这类空话；每条必须以 [mm:ss] 开头，时间只能取自转录里出现过的时间标记，不要编造。`
      : `\n\n请输出两节：\n## 概要\n2-4 句，说清这段内容到底在讲什么。\n## 要点\n3-7 条，每条具体到观点/步骤/结论，禁止写「介绍了…」。`;
    return chat(this.settings, [
      { role: "system", content: "你是严谨的中文笔记助手。只依据给定内容，不编造。输出 Markdown，始终使用简体中文，不要使用繁体字。" },
      { role: "user", content: head + ask },
    ], { tag: "笔记" });
  }

  rememberSummary(key, summary) {
    if (!summary || !key) return;
    const cache = this.settings.summaryCache || (this.settings.summaryCache = {});
    cache[key] = { summary, at: Date.now() };
    // 只留最近 200 条，再多也不太会重复生成
    const keys = Object.keys(cache);
    if (keys.length > 200) for (const k of keys.slice(0, keys.length - 200)) delete cache[k];
    clearTimeout(this._summaryCacheTimer);
    this._summaryCacheTimer = setTimeout(() => { this.saveSettings().catch(() => {}); }, 2000);
  }

  /** 深度笔记：四节结构（概要/要点/概念/金句），长转录分段提炼后再汇总 */
  async summarizeDeep(meta, text, opts) {
    opts = opts || {};
    const model = this.settings.noteModel || undefined;
    const sys = "你是严谨的中文视频笔记编辑。只依据给定材料，不编造事实与时间。输出 Markdown，始终使用简体中文，不要使用繁体字。";
    const body = String(text || "");
    const withTs = !!opts.withTimestamps;
    // 文章笔记用自己那套模板，和视频笔记分开
    const isArticle = !!opts.article;
    // 进度：长转录才有分段（有真实百分比）；短转录只有一个阶段
    const report = (ev) => { try { if (typeof opts.onProgress === "function") opts.onProgress(ev); } catch (e) { /* ignore */ } };

    // 长转录先按 9000 字符切段，各段提炼要点（map），再据此写整篇（reduce），避免 2 万字符截断丢内容
    const chunks = [];
    let buf = [];
    let size = 0;
    for (const ln of body.split(/\r?\n/)) {
      buf.push(ln);
      size += ln.length + 1;
      if (size >= 9000) {
        chunks.push(buf.join("\n"));
        buf = [];
        size = 0;
      }
    }
    if (buf.length) chunks.push(buf.join("\n"));

    let material;
    if (chunks.length > 2) {
      // 各段彼此独立，串行要等 N 倍模型往返（长视频 10+ 段就是 5-7 分钟）。
      // 并发 3 段：既把总耗时压到约 1/3，又不至于并发太高触发平台风控。
      let doneChunks = 0;
      report({ stage: "分段提炼", done: 0, total: chunks.length });
      const got = await mapLimit(chunks, 3, async (chunk, i) => {
        const askMap = `这是长视频转录的第 ${i + 1}/${chunks.length} 段。只输出这一段的要点，最多 12 行：\n` +
          (withTs
            ? "- 每行 `- [mm:ss] 具体观点/步骤/数字/结论`；时间只能取自本段转录里出现过的 [mm:ss]，不要编造\n"
            : "- 每行 `- 具体观点/步骤/数字/结论`\n") +
          "- 禁止「介绍了…」「讲了…」这类空话；不要输出任何标题";
        // map 是最简单的活：走便宜模型（没配就用默认模型）
        const text = await chat(this.settings, [
          { role: "system", content: sys },
          { role: "user", content: `标题：${meta.title}\n\n${chunk}\n\n${askMap}` },
        ], { model: cheapModel(this.settings, model), maxTokens: 2400, tag: "笔记·分段提炼" });
        doneChunks += 1;
        report({ stage: "分段提炼", done: doneChunks, total: chunks.length });
        return text ? `【第 ${i + 1} 段】\n${text.trim()}` : "";
      });
      // mapLimit 按原顺序返回，过滤掉空段后仍是「第 1 段、第 2 段…」的原始顺序
      const maps = got.filter(Boolean);
      material = maps.length ? maps.join("\n\n") : body.slice(0, 18000);
    } else {
      material = body.slice(0, 20000);
    }

    const defaultAsk = withTs ? DEFAULT_PROMPT_DEEP_TS : DEFAULT_PROMPT_DEEP_ARTICLE;
    // 设置里改过就用自定义模板；空着用上面的内置模板。视频 / 文章各用各的模板，互不影响
    const custom = isArticle ? this.settings.promptDeepArticle : this.settings.promptDeep;
    const ask = String(custom || "").trim() || defaultAsk;

    report({ stage: chunks.length > 2 ? "写成笔记" : "AI 生成笔记", done: 0, total: 0 });
    const out = await chat(this.settings, [
      { role: "system", content: sys },
      { role: "user", content: `标题：${meta.title}\n来源：${meta.author || "未知"}\n\n材料：\n${material}\n\n${ask}` },
    ], { model, maxTokens: 6000, temperature: 0.25, tag: "笔记" });
    // 推理型模型可能把额度花在思考上导致正文为空，这时抛错让 summarize 回退简版
    if (!String(out || "").trim()) throw new Error("深度笔记返回为空（模型额度可能被推理占满）");
    return out;
  }

  /** 逐字稿校对：只修同音错字与专有名词；行号对不上就整批保留原文 */
  async proofreadTranscript(segs, onProgress) {
    const model = String(this.settings.asrProofreadModel || "").trim() || undefined;
    const sys = "你是逐字稿校对员。任务：\n1. 修正语音识别造成的同音错别字与专有名词（如 figma→Figma、cloud code→Claude Code、全站开发→全栈开发）；\n2. 原文没有标点，请补上逗号、句号等标点并合理断句，让句子读得通；\n3. 不要改写句子、不要增删字词、不要合并或拆分条目，数字与英文专名用正确写法。\n严格按「序号|文本」原样输出，行数与序号必须完全一致，不要输出任何解释。";
    let fixedCount = 0;
    const runPart = async (part) => {
      const numbered = part.map((x, j) => `${j + 1}|${x[1]}`).join("\n");
      let fixed = "";
      try {
        // 额度按输入长度估：输出≈输入（约 1 字 ≈ 1.3 token），固定 8000 对 40 行来说白白放大了上限
        fixed = await chat(this.settings, [
          { role: "system", content: sys },
          { role: "user", content: numbered },
        ], { model, temperature: 0, maxTokens: Math.min(8000, Math.ceil(numbered.length * 1.6) + 400), tag: "转录校对" });
      } catch (e) {
        console.debug("[vns] 校对请求失败，保留原文", e);
        return null;
      }
      const got = new Map();
      for (const ln of String(fixed || "").split(/\r?\n/)) {
        const m = ln.match(/^\s*(\d+)\s*[|｜]\s*(.+?)\s*$/);
        if (m) got.set(Number(m[1]), m[2]);
      }
      if (!part.every((x, j) => got.has(j + 1))) return null;
      return part.map((x, j) => [x[0], got.get(j + 1)]);
    };
    const handle = async (part) => {
      const r = await runPart(part);
      if (r) { fixedCount += r.length; return r; }
      if (part.length > 6) {
        // 对半拆开后两半彼此独立，一起跑（拆到不能再拆的降级路径，量很小）
        const mid = Math.ceil(part.length / 2);
        const [a, b] = await Promise.all([handle(part.slice(0, mid)), handle(part.slice(mid))]);
        return a.concat(b);
      }
      return part;
    };
    // ③ 省钱：Whisper 给了每段置信度。只把「拿不准」的段送模型校对，拿得准的原文直接用。
    //   开关「校对全部段落」可以退回旧行为。
    const all = this.settings.asrProofreadAll !== false;
    const idx = segs.map((_, i) => i).filter((i) => all || Number(segs[i][2]) === 1);
    const out = segs.map((x) => [x[0], x[1]]);
    // 批次之间彼此独立：串行时 500 条字幕 = 25 次模型往返。
    // 并发 3 批（每批 40 条），总耗时压到约 1/3；fixedCount 是同步累加，并发下依然准确。
    const batch = 40;
    const batches = [];
    for (let i = 0; i < idx.length; i += batch) batches.push(idx.slice(i, i + batch).map((k) => segs[k]));
    let doneBatches = 0;
    if (batches.length && typeof onProgress === "function") onProgress({ stage: "校对逐字稿", done: 0, total: batches.length });
    const results = await mapLimit(batches, 3, async (part) => {
      const got = await handle(part);
      doneBatches += 1;
      if (typeof onProgress === "function") onProgress({ stage: "校对逐字稿", done: doneBatches, total: batches.length });
      return got;
    });
    // handle 按批内顺序返回，要按原序号写回
    let cursor = 0;
    for (const got of results) {
      for (const x of got) { out[idx[cursor]] = [x[0], x[1]]; cursor += 1; }
    }
    this.settings.lastProofread = `${fixedCount}/${idx.length}`;
    this.settings.lastProofreadAt = new Date().toISOString();
    try { const p = this.saveSettings(); if (p && p.catch) p.catch(() => {}); } catch (e) { /* ignore */ }
    console.debug(`[vns] 校对完成：${fixedCount}/${idx.length} 段已处理`);
    return out;
  }

  async translate(text) {
    const chunks = String(text).match(/[\s\S]{1,4000}/g) || [];
    // 各块独立翻译，并发 3 块；mapLimit 保证结果仍按原文顺序拼接
    const out = await mapLimit(chunks, 3, (c) => chat(this.settings, [
      { role: "system", content: `把下面的内容翻译成${this.settings.translateTo === "zh" || !this.settings.translateTo ? "简体中文" : this.settings.translateTo}，保留时间戳与分段，不要解释。` },
      { role: "user", content: c },
    ], { tag: "翻译" }));
    return out.join("\n\n");
  }

  async noteText() {
    const f = this.app.workspace.getActiveFile();
    if (!f) throw new Error("先打开一篇笔记");
    return { file: f, text: await this.app.vault.read(f) };
  }

  async summarizeCurrentNote() {
    const { file, text } = await this.noteText();
    const body = text.replace(/^---[\s\S]*?---/, "").trim();
    const md = await this.summarize({ title: file.basename }, body);
    await this.app.vault.process(file, (d) => `${d.trimEnd()}\n\n${md}\n`);
    new Notice("已追加 AI 摘要");
  }

  async translateCurrentNote() {
    const { file, text } = await this.noteText();
    const body = text.replace(/^---[\s\S]*?---/, "").trim().slice(0, 8000);
    const tr = await this.translate(body);
    await this.app.vault.process(file, (d) => `${d.trimEnd()}\n\n## 译文\n\n${tr}\n`);
    new Notice("已追加译文");
  }

  /* ---------- 贴链接 → 笔记 ---------- */
  async importLinkPrompt() { new UrlModal(this.app, (u) => this.importLinkAuto(u)).open(); }

  /**
   * 命令面板 / 协议入口：和播放器那个按钮走同一套自动挑路，
   * 免得「贴链接」遇到无声视频时仍只生成一篇空笔记，用户还得再来一次
   */
  async importLinkAuto(rawUrl) {
    const url = extractUrl(rawUrl);
    if (!url) return null;
    let link = detectLink(url);
    if (link.kind === "short") {
      try { link = await this.resolveShortLink(url); } catch (e) { return this.importLink(url); }
    }
    if (link.kind !== "douyin") link.url = url;
    return this.generateNoteAuto(link, link.url || url, null, null);
  }

  async importLink(rawUrl, opts = {}) {
    // 进度回调：播放器把它接到状态行（阶段名 + 进度条 + 已用时）；没人接就静默
    const report = (ev) => { try { if (typeof opts.onProgress === "function") opts.onProgress(ev); } catch (e) { /* 进度出错不影响生成 */ } };
    const url = extractUrl(rawUrl);
    if (!url) return null;
    let link = detectLink(url);
    if (link.kind !== "douyin") link.url = url;   // 抖音保留规范地址，短链解析后也用规范地址
    report({ stage: "解析链接" });
    if (link.kind === "short") {
      new Notice("正在解析分享短链…");
      link = await this.resolveShortLink(url);
    }
    new Notice(`解析 ${link.kind} 链接…`);

    // 抖音：没有播放直链就没法转录音频，先抓一次
    if (link.kind === "douyin") {
      const fromPlayer = opts.player && opts.player.link && opts.player.link.kind === "douyin"
        ? opts.player.link : null;
      if (fromPlayer) {
        link.mediaUrl = fromPlayer.mediaUrl || "";
        if (fromPlayer.title && !/^https?:/i.test(fromPlayer.title)) link.videoTitle = fromPlayer.title;
        if (fromPlayer.author) link.videoAuthor = fromPlayer.author;
        if (fromPlayer.stats) link.videoStats = fromPlayer.stats;
        if (fromPlayer.desc) link.videoDesc = fromPlayer.desc;
        if (fromPlayer.duration) link.duration = fromPlayer.duration;
      }
      link.mediaUrl = link.mediaUrl || "";
      if (!link.mediaUrl) {
        const cap = await this.captureDouyinMedia(link);
        if (cap) {
          link.mediaUrl = isRealPlayUrl(cap.mediaUrl) ? cap.mediaUrl : "";
          if (cap.duration) link.duration = cap.duration;
          if (cap.title) link.videoTitle = cap.title;
          if (cap.desc) link.videoDesc = cap.desc;
          if (cap.author) link.videoAuthor = cap.author;
          if (cap.stats) link.videoStats = cap.stats;
        }
      }
      // 播放器只抓到占位片/没抓到：用详情接口（aweme/detail）重新解析一次真直链
      if (!isRealPlayUrl(link.mediaUrl) && link.id) {
        try {
          const fresh = await this.resolveDouyinPlay(link.id);
          const real = ((fresh && fresh.urls) || []).filter(isRealPlayUrl);
          if (real.length) link.mediaUrl = real[0];
          else link.mediaUrl = "";
        } catch (e) {
          console.debug("[vns] 抖音直链兜底解析失败", e && e.message);
        }
      }
    }

    report({ stage: "读取页面信息" });
    const meta = link.kind === "douyin"
      ? await this.douyinMeta(link)
      : await this.fetchMeta(link);
    // 仍然只拿到登录墙：明确告知怎么解决，而不是生成一篇空笔记
    if (meta && meta.walled) {
      new Notice(
        "这篇可能需要登录才能看全文。已用浏览器会话抓过一次；"
        + "如果还是不完整，打开阅读视图登录一次（登录态会记住），再重新生成笔记。",
        12000,
      );
    }
    // 抖音：yt-dlp/页面都拿不到标题时，用详情接口（aweme/detail）的文案兜底，别让标题变 URL
    if (link.kind === "douyin" && (!meta.title || /^https?:/i.test(String(meta.title)))) {
      try {
        const det = await this.resolveDouyinPlay(link.id);
        if (det && !det.err) {
          const line = douyinTitleFromDesc(det.desc);
          if (line) meta.title = line;
          if (!meta.author && det.author) meta.author = det.author;
          if (!meta.description && det.desc) meta.description = det.desc;
          if (!meta.duration && det.dur) meta.duration = det.dur;
          if (!link.mediaUrl && det.urls && det.urls[0]) link.mediaUrl = det.urls[0];
          if (meta.title && !/^https?:/i.test(String(meta.title))) this.writeFavFolderProbe({ tag: "import-title-from-detail", at: new Date().toISOString(), id: link.id }).catch(() => {});
        }
      } catch (e) { console.debug("[vns] 详情兜底取标题失败", e.message); }
    }
    if (link.videoTitle && (!meta.title || /^https?:/i.test(String(meta.title)))) meta.title = link.videoTitle;
    if (link.videoAuthor && !meta.author) meta.author = link.videoAuthor;
    if (link.videoStats && !meta.stats) meta.stats = link.videoStats;
    if (link.videoDesc && (!meta.description || meta.description.length < link.videoDesc.length)) {
      meta.description = link.videoDesc;
    }
    let transcript = [];
    if (Array.isArray(opts.transcript) && opts.transcript.length) {
      // 调用方（generateNoteAuto）已经把字幕 / 转录拿到了，别再跑一遍
      transcript = opts.transcript;
    } else if (["bilibili", "youtube", "douyin", "direct"].includes(link.kind)) {
      report({ stage: "找平台字幕" });
      transcript = await this.fetchTranscript(link);
      if (!transcript.length) {
        // 复用上次的转录缓存，避免同一视频重复跑 Whisper（旧缓存可能是坏结果，质量闸门要过一遍）
        const cached = await this.loadPanelData(link);
        if (cached && Array.isArray(cached.transcript) && cached.transcript.length
          && !transcriptLooksBad(cached.transcript, link.duration || meta.duration)) {
          transcript = cached.transcript;
          new Notice("复用上次的转录缓存", 3000);
        }
      }
      if (!transcript.length && this.settings.asrEnabled) {
        new Notice("没有平台字幕，改用本地 Whisper 转录（可能要 1-3 分钟）…", 6000);
        report({ stage: "本地转录（Whisper）" });
        transcript = await this.localTranscript(link, report);
      }
    }
    let article = "";
    if (meta.html && ["weixin", "web", "netdisk"].includes(link.kind)) {
      // 只取正文：先按站点选择器/密度算法抽，抽不出来才退回整页转文本
      const main = extractMainText(meta.html);
      article = (main && main.length > 200 ? main : htmlToText(meta.html)).slice(0, 20000);
    }
    const bodyText = transcript.length ? transcript.map((x) => x[1]).join("\n") : article;

    let summary = "";
    if (this.settings.autoSummarize && this.hasLlm() && bodyText) {
      // 文章用「文章笔记提示词模板」，视频用自己的那套（见 summarizeDeep）
      const isArticle = ["web", "weixin", "netdisk"].includes(link.kind);
      report({ stage: bodyText.length > 20000 ? "AI 生成笔记（分段提炼）" : "AI 生成笔记" });
      try { summary = await this.summarize(meta, bodyText, { article: isArticle, onProgress: report }); } catch (e) { summary = `> 摘要生成失败：${e.message}`; }
    }

    // 平台没给标题（抖音常见）时，从摘要/转录里起一个像样的标题，别拿 URL 当标题
    if (!meta.title || /^https?:/i.test(String(meta.title))) {
      const sp = splitSummary(summary);
      let derived = (sp.points || "").split("\n")[0].replace(/^[-*\s>]+/, "").replace(/\*\*/g, "").trim();
      if (!derived && transcript.length) derived = String(transcript[0][1] || "").trim();
      if (derived) {
        derived = derived.replace(/[。！？!?].*$/, "").slice(0, 40);
        if (derived.length >= 6) meta.title = derived;
      }
    }
    // 最后兜底：仍然没有标题就用「抖音视频 <id>」，别把 URL 当文件名
    if (link.kind === "douyin" && (!meta.title || /^https?:/i.test(String(meta.title)))) {
      meta.title = `抖音视频 ${link.id}`;
    }

    report({ stage: "写入笔记" });
    const md = this.buildNote(link, meta, { transcript, article, summary });
    // opts.folder：调用方指定落盘目录（B站收藏夹按「<收藏目录>/B站收藏/<夹名>」分类）
    const targetDir = normalizePath(
      String((opts && opts.folder) || this.settings.inboxFolder || "").replace(/^\/+|\/+$/g, "") || "Clippings"
    );
    await ensureFolder(this.app, targetDir);
    const path = uniquePath(this.app, targetDir, slug(meta.title));
    const file = await this.app.vault.create(path, md);
    this.rememberNote(url, path);
    // 概要 + 时间戳存到隐藏目录，供播放器下方面板读取
    await this.savePanelData(link, {
      title: meta.title,
      overview: splitSummary(summary).overview,
      transcript,
      // 这篇是走哪条路生成的（平台字幕 / 本地转录 / 复用缓存 / 画面识别 …），面板上会显示一行
      source: String((opts && opts.noteSource) || "").trim(),
    });

    if (opts.player instanceof VideoPlayerView) {
      opts.player.notePath = path;
      opts.player.link = opts.player.link || link;
      opts.player.loadSummaryPanel().catch(() => {});
    }
    if (this.settings.autoCanvas) {
      try {
        const canvasPath = await this.makeCanvas(meta.title, md, this.settings.canvasFolder);
        await this.linkCanvasInNote(file, canvasPath);
      } catch (e) { console.debug(e); new Notice(`Canvas 生成失败：${e.message}`, 6000); }
    }
    new Notice(`已生成笔记：${path}`, 6000);
    // 没有音轨/字幕：提示可以改用画面生成（有视觉模型时才有意义）
    if (!transcript.length && !article && !["web", "weixin", "netdisk"].includes(link.kind)) {
      new Notice(this.visualModelName()
        ? "这篇没有音轨或字幕：用命令面板（Ctrl+P）的「用画面生成笔记」，按画面生成一篇"
        : "这篇没有音轨或字幕：先在设置里配好视觉模型，再用命令面板的「用画面生成笔记」", 9000);
    }
    return file;
  }

  /* ---------- 一个按钮：自动挑生成方式 ---------- */

  /**
   * 用户只点「生成笔记」，由这里决定走哪条路：
   *   ① 网页 / 文章 → 直接抓正文做笔记
   *   ② 视频先探音轨：没有音轨 → 画面笔记（内容都在画面里）
   *   ③ 有音轨：平台字幕优先，其次本地 Whisper
   *   ④ 有声但没转出人声（纯 BGM）→ 看画面里是不是烧着字幕 → 字幕转写，否则画面笔记
   */
  async generateNoteAuto(link, url, player, onProgress, extra) {
    const report = (ev) => { try { if (typeof onProgress === "function") onProgress(ev); } catch (e) { /* ignore */ } };
    const base = Object.assign({ player, onProgress: report }, extra || {});
    const isVideo = !!link && ["bilibili", "youtube", "douyin", "direct", "file"].includes(link.kind);

    // 设置里可以强制一种方式；默认 auto 交给下面的判断
    const mode = String(this.settings.noteMode || "auto");
    if (mode === "transcript") return this.importLink(url, Object.assign({}, base, { noteSource: "转录（手动指定）" }));
    if (mode === "visual" && isVideo) {
      return this.generateVisualNote(link, Object.assign({}, base));
    }

    if (!isVideo) return this.importLink(url, Object.assign({}, base, { noteSource: "网页正文" }));

    // ② 上一条笔记已经转录过就直接复用：这是最便宜的来源（0 token、0 网络），
    //    旧缓存可能是坏结果，过一遍质量闸门再用
    const cached = await this.loadPanelData(link).catch(() => null);
    const cachedTr = (cached && Array.isArray(cached.transcript)) ? cached.transcript : [];
    if (cachedTr.length && !transcriptLooksBad(cachedTr, Number(link.duration) || 0)) {
      report({ stage: "复用上次的转录" });
      return this.importLink(url, Object.assign({}, base, { transcript: cachedTr, noteSource: "复用缓存" }));
    }

    report({ stage: "检查音轨" });
    const src = await this.visualMediaSource(link);
    const hasAudio = src ? await this.hasAudioStream(src) : true;

    if (!hasAudio) {
      report({ stage: "没有音轨，改读画面" });
      return this.generateVisualNote(link, Object.assign({}, base));
    }
    // 本地文件不走转录：asr_bridge 是用 yt-dlp 抓流的，拿不到本机路径（和 1.2.x 的行为一致）
    if (link.kind === "file") return this.importLink(url, Object.assign({}, base, { noteSource: "本地文件" }));

    report({ stage: "找平台字幕" });
    const subs = await this.fetchTranscript(link).catch(() => []);
    if (subs.length) return this.importLink(url, Object.assign({}, base, { transcript: subs, noteSource: "平台字幕" }));

    report({ stage: "本地转录（Whisper）" });
    const tr = await this.localTranscript(link, report, { quiet: true }).catch(() => []);
    const dur = Number(link.duration) || 0;
    if (tr.length && !transcriptLooksBad(tr, dur)) {
      return this.importLink(url, Object.assign({}, base, { transcript: tr, noteSource: "本地转录" }));
    }

    // 有声却转不出人声（多半是纯 BGM）：先看画面里有没有烧着的字幕
    report({ stage: "看画面里有没有字幕" });
    if (await this.probeBurnedSubtitles(src, dur)) {
      report({ stage: "字幕烧在画面里，改抄字幕" });
      return this.generateSubtitleNote(link, { player, onProgress: report });
    }
    report({ stage: "改读画面" });
    return this.generateVisualNote(link, { player, onProgress: report });
  }

  /** ffprobe 看一眼有没有音轨：没音轨的视频，Whisper 那条路必然空转 */
  async hasAudioStream(src) {
    try {
      const out = await runProcess("ffprobe",
        ["-v", "error", "-select_streams", "a", "-show_entries", "stream=index", "-of", "csv=p=0", src],
        undefined, 20000);
      return String(out || "").trim().length > 0;
    } catch (e) {
      return true;   // 探测失败就当有音轨，保持原来的行为
    }
  }

  /** 抽 3 帧底部画面，看有没有字幕文字（判「字幕烧在画面里」用）。
   *  优先本地 OCR（0 token）；装不上或读不出来才用视觉模型 */
  async probeBurnedSubtitles(src, dur) {
    const total = Number(dur) || 0;
    if (!total) return false;
    const frameOpts = { maxFrames: 3, cropBottom: 0.24, width: 1280, step: Math.max(1, total / 4) };
    if (this.settings.localOcr !== false && await this.localOcrReady()) {
      try {
        const rows = await this.ocrSubtitleFrames(src, total, frameOpts, null);
        return rows.length > 0;
      } catch (e) { /* 落到视觉模型 */ }
    }
    if (!this.visualModelName()) return false;
    try {
      const frames = await this.extractKeyFrames(src, total, frameOpts);
      let hit = 0;
      for (const fr of frames.slice(0, 3)) {
        try { if (cleanSubtitleLine(await this.readSubtitleFrame(fr.b64, fr.t))) hit += 1; } catch (e) { /* 单帧失败不算 */ }
      }
      return hit > 0;
    } catch (e) {
      return false;
    }
  }

  /* ---------- 画面笔记（无音轨视频：内容都在画面里） ---------- */

  visualModelName() { return String(this.settings.visionModel || "").trim(); }

  /**
   * 视觉模型体检：配的模型已经不在当前 magpie 网关列表里时（改名/下线，调用会 403/404），
   * 给一句照着做就行的提示。列表没拉到时不做判断，避免误报。
   */
  visionModelHint() {
    const m = this.visualModelName();
    if (!m) return "先设置视觉模型（设置 → 模型 API → 视觉模型；要能读图的那种）";
    const list = this.magpieModels || [];
    if (this.settings.magpieEnabled && list.length && !list.includes(m)) {
      return `视觉模型「${m}」不在这台网关的模型列表里（可能已下线或改名），读图会失败。`
        + "到 设置 → 模型 API → 视觉模型，点「刷新」后换一个能读图的模型";
    }
    return "";
  }

  /** ffmpeg 的输入：本地文件给路径，网络流给本机代理地址（能补 Referer/Cookie，HLS 也能读） */
  async visualMediaSource(link) {
    if (!link) return "";
    if (link.playSrc && /^http:\/\/127\.0\.0\.1:/i.test(link.playSrc)) return link.playSrc;
    if (link.kind === "file") {
      const p = String(link.url || "");
      if (nodeFs && p && nodeFs.existsSync(p)) return p;
      const f = link.file || this.app.vault.getAbstractFileByPath(normalizePath(p));
      if (f && f.path && this.app.vault.adapter.getFullPath) {
        const abs = this.app.vault.adapter.getFullPath(f.path);
        if (abs && nodeFs && nodeFs.existsSync(abs)) return abs;
      }
      return "";
    }
    // 抖音：播放器还没解析直链时自己解析一次（不需要等播放器就绪）
    if (link.kind === "douyin" && !link.mediaUrl) {
      try {
        const det = await this.resolveDouyinPlay(link.id);
        const u = ((det && det.urls) || []).find((x) => isRealPlayUrl(x));
        if (u) {
          link.mediaUrl = u;
          if (!link.duration && det.dur) link.duration = det.dur;
        }
      } catch (e) { /* 解析失败就按没有源处理 */ }
    }
    if (link.mediaUrl) return await this.mediaProxyUrl(link.mediaUrl);
    return "";
  }

  async probeMediaDuration(src) {
    try {
      const out = await runProcess("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", src], undefined, 30000);
      const d = Number(String(out).trim());
      return Number.isFinite(d) && d > 0 ? d : 0;
    } catch (e) {
      return 0;
    }
  }

  /**
   * 抽关键帧：每 step 秒取一帧，8×8 指纹去重（没翻页的帧直接扔掉）。
   * 返回 [{ t, b64 }]。
   */
  async extractKeyFrames(src, dur, opts) {
    opts = opts || {};
    const maxFrames = Math.max(3, Math.min(240, Number(opts.maxFrames) || 60));
    const wantStep = Math.max(0.5, Number(opts.step) || Math.max(2, (Number(dur) || 0) / maxFrames || 2));
    // 帧数有硬上限：长视频按原步长抽，会在前几分钟就把额度用光（后半段完全没覆盖，笔记只剩开头）。
    // 所以步长至少放到「刚好覆盖整段」——抽稀总比只覆盖开头强。
    const step = Math.max(wantStep, (Number(dur) || 0) / maxFrames);
    // 字幕模式：裁掉画面上部 24%，保留下方大部分（字幕在这一带，留宽一点能容纳两行和不规则位置）。
    // 实测只留最底 24% 反而更慢、还多出噪声行，所以保持现在的裁法
    const crop = Math.max(0, Math.min(0.5, Number(opts.cropBottom) || 0));
    const vf = crop > 0
      ? `crop=iw:ih*${(1 - crop).toFixed(3)}:0:ih*${crop.toFixed(3)},scale=${opts.width || 1280}:-2`
      : `scale=${opts.width || 1280}:-2`;
    const tmpRoot = nodePath.join(nodeOs.tmpdir(), `vns-frames-${Date.now()}`);
    nodeFs.mkdirSync(tmpRoot, { recursive: true });
    const frames = [];
    let prevHash = null;
    try {
      const total = Number(dur) || step * maxFrames;
      for (let t = Math.min(step, total); t < total - 0.3; t += step) {
        const png = nodePath.join(tmpRoot, `f-${Math.round(t * 10)}.png`);
        try {
          await runProcess("ffmpeg", ["-v", "error", "-ss", t.toFixed(2), "-i", src, "-frames:v", "1",
            "-vf", vf, "-y", png], undefined, 60000);
        } catch (e) {
          continue;
        }
        if (!nodeFs.existsSync(png)) continue;
        // 字幕模式：8×8 哈希分不清字幕，改比「亮字掩码」——同一句字幕的帧直接跳过，不送视觉模型
        if (opts.dedupe !== false && crop > 0) {
          try {
            const g = await runProcessBinary("ffmpeg", ["-v", "error", "-i", png, "-vf", "scale=320:-2",
              "-pix_fmt", "gray", "-f", "rawvideo", "-"], 20000);
            if (prevHash && brightMaskXor(prevHash, g) < 0.3) {
              if (!opts.pathsOnly) continue;
              try { nodeFs.unlinkSync(png); } catch (e) { /* ignore */ }
              continue;
            }
            // 整条字幕区几乎是纯色（没有字）：别浪费一次 OCR
            let lo = 255;
            let hi = 0;
            for (let k = 0; k < g.length; k += 1) { const v = g[k]; if (v < lo) lo = v; if (v > hi) hi = v; }
            if (g.length && hi - lo < 32) {
              try { nodeFs.unlinkSync(png); } catch (e) { /* ignore */ }
              prevHash = g;
              continue;
            }
            prevHash = g;
          } catch (e) { /* 指纹取不到就当没重复 */ }
          // pathsOnly：本地 OCR 用，只记路径、不转 base64（省内存），临时目录留给调用方删
          frames.push(opts.pathsOnly ? { t, path: png } : { t, b64: nodeFs.readFileSync(png).toString("base64") });
          if (frames.length >= maxFrames) break;
          continue;
        }
        let hash = [];
        try {
          const raw = await runProcessBinary("ffmpeg", ["-v", "error", "-i", png, "-vf", "scale=8:8",
            "-pix_fmt", "gray", "-f", "rawvideo", "-"], 20000);
          hash = frameHash(raw);
        } catch (e) { hash = []; }
        if (opts.dedupe !== false && prevHash && hash.length && frameHashDistance(prevHash, hash) < 8) continue;
        if (hash.length) prevHash = hash;
        frames.push({ t, b64: nodeFs.readFileSync(png).toString("base64") });
        if (frames.length >= maxFrames) break;
      }
      return frames;
    } finally {
      // pathsOnly：临时目录交给调用方删（OCR 还要用里面的图）
      if (!opts.pathsOnly) {
        try { nodeFs.rmSync(tmpRoot, { recursive: true, force: true }); } catch (e) { /* ignore */ }
      }
    }
  }

  /** 本地 OCR 是否可用（第一次探一下，结果缓存；装不上就永远走视觉模型） */
  async localOcrReady() {
    if (this._localOcrOk !== undefined) return this._localOcrOk;
    this._localOcrOk = false;
    if (!cp) return false;
    for (const bin of this.pythonCandidates()) {
      try {
        await runProcess(bin, ["-c", "import rapidocr_onnxruntime"], undefined, 25000);
        this._localOcrOk = true;
        break;
      } catch (e) { /* 换下一个解释器 */ }
    }
    console.debug("[vns] 本地 OCR 可用：", this._localOcrOk);
    return this._localOcrOk;
  }

  /**
   * 用本地 OCR 抄字幕条：0 token、不联网。
   * 抽帧（含亮字掩码去重 + 空白帧跳过）→ asr_bridge.py --ocr → 合并 [[秒, 文本]]
   */
  async ocrSubtitleFrames(src, dur, opts, onProgress) {
    const report = this.progressReporter({ onProgress });
    const frames = await this.extractKeyFrames(src, dur, Object.assign({}, opts, { pathsOnly: true }));
    if (!frames.length) return [];
    const dir = nodePath.dirname(frames[0].path);
    try {
      report({ stage: "本地 OCR 抄字幕", done: 0, total: frames.length });
      // 实测：拆成多进程反而更慢（每进程要多花 ~15s 初始化，而且 onnxruntime 本身已经多线程），
      // 所以固定一次调用传完全部图片。
      const rows = await this.runOcrBatch(frames.map((f) => f.path), report);
      report({ stage: "本地 OCR 抄字幕", done: frames.length, total: frames.length });
      return rows.sort((a, b) => a[0] - b[0]);
    } finally {
      try { nodeFs.rmSync(dir, { recursive: true, force: true }); } catch (e) { /* ignore */ }
    }
  }

  /** 跑一批本地 OCR：优先常驻 worker（RapidOCR 也只初始化一次），失败再起一次性进程 */
  async runOcrBatch(paths, report) {
    const viaWorker = await this.asrWorkerCall({ cmd: "ocr", images: paths }, 20 * 60 * 1000);
    if (viaWorker && !viaWorker.error && Array.isArray(viaWorker.segments)) {
      this.touchAsrWorkerIdle();
      return viaWorker.segments
        .map((x) => [Number(x[0]), cleanSubtitleLine(x[1])])
        .filter((x) => x[1]);
    }
    const script = this.ensureBridgeFile() || this.bridgePath;
    const hasFile = !!(script && nodeFs.existsSync(script));
    const embeddedSource = Buffer.from(ASR_BRIDGE_B64, "base64").toString("utf8");
    const workDir = hasFile ? nodePath.dirname(script) : nodeOs.tmpdir();
    const args = (hasFile ? [script] : ["-c", embeddedSource]).concat(["--ocr", "--images"], paths);
    let out = "";
    for (const bin of this.pythonCandidates()) {
      try { out = await runProcess(bin, args, workDir, 20 * 60 * 1000); break; } catch (e) {
        console.debug("[vns] 本地 OCR 失败", bin, (e && e.message) || e);
      }
    }
    const line = String(out || "").trim().split(/\r?\n/).filter(Boolean).pop() || "{}";
    const parsed = JSON.parse(line);
    if (parsed.error) throw new Error(parsed.error);
    return (parsed.segments || [])
      .map((x) => [Number(x[0]), cleanSubtitleLine(x[1])])
      .filter((x) => x[1]);
  }

  /** 视觉模型读一帧：只让它抄画面里真实出现的东西，不让它推测画面外内容 */
  async describeFrame(b64, t, idx, total) {
    const model = this.visualModelName();
    if (!model) throw new Error("先设置视觉模型（设置 → 模型 API → 视觉模型）");
    const ask = `这是视频第 ${idx + 1}/${total} 个关键画面（${fmtTime(t)}）。用两行格式输出：\n`
      + "第一行：一句话标题（这一页在讲什么）\n"
      + "第二行起：把画面里出现的标题/要点/表格文字原样抄下来，一行一条（没有文字就写一句客观描述）。\n"
      + "只写画面里真实出现的内容，不要推测、不要补充背景知识。";
    const text = await chat(this.settings, [{
      role: "user",
      content: [
        { type: "text", text: ask },
        { type: "image_url", image_url: { url: `data:image/png;base64,${b64}` } },
      ],
    }], { model, maxTokens: 500, timeoutMs: 90000, temperature: 0.1, tag: "画面笔记" });
    return String(text || "").trim();
  }

  /** 字幕模式：只读画面底部那条字幕，原样抄下来 */
  async readSubtitleFrame(b64, t) {
    const model = this.visualModelName();
    if (!model) throw new Error("先设置视觉模型（设置 → 模型 API → 视觉模型）");
    const text = await chat(this.settings, [{
      role: "user",
      content: [
        { type: "text", text: `这是视频 ${fmtTime(t)} 处的画面（已裁到字幕区）。只做一件事：把画面里的字幕文字原样抄下来，一行一条；`
          + "没有字幕就只输出一个减号 -。不要描述画面、不要翻译、不要补字。" },
        { type: "image_url", image_url: { url: `data:image/png;base64,${b64}` } },
      ],
    }], { model, maxTokens: 200, timeoutMs: 60000, temperature: 0, tag: "字幕转写" });
    return String(text || "").trim();
  }

  /**
   * 字幕转写（方案 2）：画面里烧着字幕的视频，逐秒取底部字幕区 → 视觉模型抄字 →
   * 去掉重复行 → 得到带时间戳的「伪逐字稿」，之后走的就是现有笔记管线。
   */
  async generateSubtitleNote(link, opts) {
    opts = opts || {};
    if (!link) throw new Error("先加载一个视频");
    if (!this.hasLlm()) throw new Error("先配好模型（magpie 路由或 API Key）");
    const src = await this.visualMediaSource(link);
    if (!src) throw new Error("拿不到视频源：先用播放器打开它，或改成「本地文件」");
    const dur = Number(link.duration) || await this.probeMediaDuration(src);
    if (!dur) throw new Error("拿不到时长，字幕转写需要时长才能按时抽帧");
    const wantStep = Math.max(0.6, Math.min(4, Number(opts.step) || Number(this.settings.visualSubtitleStep) || 1.2));
    // 抽帧硬上限 240（extractKeyFrames 里那一层）。按原步长算，20 分钟的视频只能覆盖前 4.8 分钟，
    // 后半段字幕直接丢——所以这里先把步长拉到能盖住整段，再按实际步长抽。
    const maxFrames = Math.max(10, Math.min(240, Math.ceil(dur / wantStep)));
    const stepSec = Math.max(wantStep, dur / maxFrames);
    const report = this.progressReporter(opts);

    // ① 先试本地 OCR：0 token、不联网，装得上就不必用视觉模型
    let rows = [];
    const frameOpts = { step: stepSec, maxFrames, cropBottom: 0.24, width: 1280 };
    if (this.settings.localOcr !== false && await this.localOcrReady()) {
      report({ stage: "本地 OCR 抄字幕", done: 0, total: 0 });
      new Notice(`正在抽字幕帧并本地 OCR（每 ${stepSec.toFixed(1)}s 一帧）…`, 5000);
      try {
        rows = dedupeSubtitleRows(await this.ocrSubtitleFrames(src, dur, frameOpts, report));
        console.debug(`[vns] 本地 OCR 抄到 ${rows.length} 行`);
      } catch (e) {
        console.debug("[vns] 本地 OCR 失败，改走视觉模型", (e && e.message) || e);
        rows = [];
      }
    }

    // ② 本地 OCR 不可用 / 抄不到东西 → 视觉模型
    if (rows.length < 3) {
      const vHint = this.visionModelHint();
      if (vHint) throw new Error(vHint);
      report({ stage: "抽字幕帧", done: 0, total: 0 });
      new Notice(`正在抽字幕帧（每 ${stepSec.toFixed(1)}s 一帧，约 ${maxFrames} 帧）…`, 5000);
      // 抽帧时就按「亮字掩码」去掉同一句字幕的重复帧，只把字幕变了的帧交给视觉模型
      const frames = await this.extractKeyFrames(src, dur, frameOpts);
      if (!frames.length) throw new Error("没抽到画面：视频源打不开，或这个编码不支持");
      new Notice(`字幕条 ${frames.length} 帧（已去掉重复画面），开始抄字…`, 5000);
      let done = 0;
      const tasks = frames.map((fr, i) => async () => {
        let line = "";
        try { line = cleanSubtitleLine(await this.readSubtitleFrame(fr.b64, fr.t)); } catch (e) { line = ""; }
        done += 1;
        report({ stage: "抄字幕", done, total: frames.length });
        return { t: fr.t, line, i };
      });
      const got = await mapLimit(tasks, 2, (fn) => fn());
      rows = dedupeSubtitleRows(got.sort((a, b) => a.t - b.t).map((x) => [x.t, x.line]));
      if (!rows.length) throw new Error("画面里没读到可用字幕（本地 OCR 与视觉模型都没读到）");
    }
    if (rows.length < 3) throw new Error(`画面里只读到 ${rows.length} 行字幕，够不成一篇笔记`);
    const transcript = rows;
    const meta = {
      title: this.visualNoteTitle(link, rows.map((r) => ({ t: r[0], text: r[1] }))),
      author: link.author || "",
      description: link.description || "",
    };
    const bodyText = transcript.map((x) => `[${fmtTime(x[0])}] ${x[1]}`).join("\n");
    let summary = "";
    try {
      report({ stage: "写成笔记", done: 0, total: 0 });
      summary = await this.summarize({ title: meta.title, author: meta.author }, bodyText, { withTimestamps: true, onProgress: report });
    } catch (e) {
      summary = `> 字幕笔记合成失败：${(e && e.message) || e}`;
    }
    const md = this.buildNote(link, meta, { summary, transcript });
    const targetDir = normalizePath(
      String((opts && opts.folder) || this.settings.inboxFolder || "").replace(/^\/+|\/+$/g, "") || "Clippings"
    );
    await ensureFolder(this.app, targetDir);
    const path = uniquePath(this.app, targetDir, slug(meta.title));
    const file = await this.app.vault.create(path, md);
    this.rememberNote(link.url, path);
    await this.savePanelData(link, { title: meta.title, overview: splitSummary(summary).overview, transcript, source: "字幕识别" });
    if (opts.player instanceof VideoPlayerView) {
      opts.player.notePath = path;
      opts.player.loadSummaryPanel().catch(() => {});
    }
    new Notice(`已生成字幕笔记：${path}（${transcript.length} 句）`, 6000);
    return file;
  }

  /** 画面笔记的标题：链接标题是 URL 时，用第一页画面的标题行兜底 */
  visualNoteTitle(link, rows) {
    const raw = String((link && link.title) || "").trim();
    if (raw && !/^https?:/i.test(raw)) return raw;
    const first = (rows || [])
      .map((r) => String((r && r.text) || "").split(/\r?\n/)[0].trim())
      .find((x) => x.length > 2) || "";
    const head = first.split(/[—–:|：]/)[0].trim();
    if (head) return head.slice(0, 40);
    const desc = douyinTitleFromDesc((link && link.description) || "");
    return desc || `画面笔记 ${new Date().toISOString().slice(0, 10)}`;
  }

  /**
   * 画面笔记：抽关键帧 → 视觉模型逐页读 → 合成笔记。
   * 入口是命令面板的「用画面生成笔记」；播放器打开着的视频优先用它自己的源。
   */
  async generateVisualNote(link, opts) {
    opts = opts || {};
    if (!link) throw new Error("先加载一个视频");
    const vHint = this.visionModelHint();
    if (vHint) throw new Error(vHint);
    if (!this.hasLlm()) throw new Error("先配好模型（magpie 路由或 API Key）");
    const src = await this.visualMediaSource(link);
    if (!src) throw new Error("拿不到视频源：先用播放器打开它，或改成「本地文件」");
    const dur = Number(link.duration) || await this.probeMediaDuration(src);
    const limit = Math.max(3, Math.min(120, Number(opts.maxFrames) || Number(this.settings.visualMaxFrames) || 60));
    // ② 图片 token 跟分辨率走：默认 960 宽（比 1280 约省 40%）；字小的页面用 opts.width 传 1280
    const width = Math.max(480, Math.min(1920, Number(opts.width) || Number(this.settings.visualFrameWidth) || 960));
    const report = this.progressReporter(opts);
    report({ stage: "抽关键帧", done: 0, total: 0 });
    new Notice(`正在抽关键帧（上限 ${limit} 帧，${width} 宽）…`, 5000);
    const frames = await this.extractKeyFrames(src, dur, { maxFrames: limit, width });
    if (!frames.length) throw new Error("没抽到画面：视频源打不开，或这个编码不支持");

    // 截图落库并在笔记里引用；最多放 N 张，避免笔记变成图库
    const imgLimit = Math.max(0, Math.min(24, Number(this.settings.visualNoteImages) || 12));
    const picks = new Set();
    if (imgLimit > 0 && frames.length) {
      for (let k = 0; k < Math.min(imgLimit, frames.length); k += 1) {
        picks.add(imgLimit === 1 ? 0 : Math.round((k * (frames.length - 1)) / (Math.min(imgLimit, frames.length) - 1)));
      }
    }

    const rows = new Array(frames.length);
    let done = 0;
    await mapLimit(frames, 2, async (fr, i) => {
      let text = "";
      try {
        text = await this.describeFrame(fr.b64, fr.t, i, frames.length);
      } catch (e) {
        text = `（第 ${i + 1} 页读取失败：${(e && e.message) || e}）`;
      }
      // 只有要落库的那几张才留 base64，其余读完就丢（240 帧全留约 12–30 MB）
      rows[i] = { t: fr.t, text, b64: picks.has(i) ? fr.b64 : "" };
      frames[i] = null;
      done += 1;
      report({ stage: "读画面", done, total: frames.length });
    });

    let savedImgs = 0;
    let imgErr = "";
    for (const i of picks) {
      try {
        rows[i].img = await this.saveFrameImage(link, rows[i].t, `data:image/png;base64,${rows[i].b64}`);
        rows[i].b64 = "";
        savedImgs += 1;
      } catch (e) {
        if (!imgErr) imgErr = (e && e.message) || String(e);   // 图存不下不影响正文，但要说清为什么
      }
    }
    if (picks.size && !savedImgs) {
      // 一张都没存下：把 saveFrameImage 里顺手建出来的空 _frames 删掉，别在库里留个没用过的目录
      try {
        const adapter = this.app.vault.adapter;
        const dir = normalizePath(`${String(this.settings.inboxFolder || "").replace(/^\/+|\/+$/g, "") || "Clippings"}/_frames`);
        const listed = await adapter.list(dir);
        if (!(listed.files || []).length && !(listed.folders || []).length) await adapter.rmdir(dir, false);
      } catch (e) { /* 删不掉就算了，不影响笔记 */ }
      new Notice(`截图没能存进库里（${imgErr || "未知原因"}），这篇笔记里只有文字`, 8000);
    }

    const material = rows.map((r) => `[${fmtTime(r.t)}] ${String(r.text).replace(/\r?\n/g, " / ")}`).join("\n");
    let summary = "";
    try {
      report({ stage: "写成笔记", done: 0, total: 0 });
      summary = await this.summarize({ title: link.title || "视频", author: link.author || "" }, material, { withTimestamps: true, onProgress: report });
    } catch (e) {
      summary = `> 画面笔记合成失败：${(e && e.message) || e}`;
    }
    const meta = {
      title: this.visualNoteTitle(link, rows),
      author: link.author || "",
      description: link.description || "",
    };
    const md = this.buildNote(link, meta, {
      summary,
      frames: rows.map((r) => ({ t: r.t, brief: String(r.text || "").split(/\r?\n/)[0], img: r.img })),
    });
    const targetDir = normalizePath(
      String((opts && opts.folder) || this.settings.inboxFolder || "").replace(/^\/+|\/+$/g, "") || "Clippings"
    );
    await ensureFolder(this.app, targetDir);
    const path = uniquePath(this.app, targetDir, slug(meta.title));
    const file = await this.app.vault.create(path, md);
    this.rememberNote(link.url, path);
    await this.savePanelData(link, { title: meta.title, overview: splitSummary(summary).overview, transcript: [], source: "画面识别" });
    if (opts.player instanceof VideoPlayerView) {
      opts.player.notePath = path;
      opts.player.loadSummaryPanel().catch(() => {});
    }
    new Notice(`已生成画面笔记：${path}`, 6000);
    return file;
  }

  buildNote(link, meta, parts) {
    const tags = ["videos"];
    if (this.settings.clipperCompat) tags.push(this.settings.clipperTags || "clippings");

    // 视频 / 文章笔记统一只保留 title / source / author / tags 四个属性
    const fm = ["---", `title: ${fmValue(meta.title)}`, `source: ${fmValue(link.url)}`];
    if (meta.author) fm.push(`author: [${fmValue(meta.author)}]`);
    fm.push("tags:");
    for (const t of tags) fm.push(`  - ${t}`);
    fm.push("---", "");

    const body = [];
    // 不再写「播放」提示块；来源链接放在 frontmatter 的 source，点击可触发播放（见 registerObsidianProtocolHandler / 点击拦截）

    // 网页类已经有正文时，og:description 基本就是开头一段，再写一遍只会显得杂
    // 注意：正文在 parts.article 里，不能直接写 article（那是 importLink 的局部变量，
    // 这里引用会抛 ReferenceError: article is not defined，导致所有链接生成笔记都失败）
    const articleBody = String((parts && parts.article) || "");
    // 简介 / 播放数据 / 标签 / 分P 都不再写进笔记：正文只放模型按模板输出的小节
    if (parts.summary) {
      // 模板里写几节，笔记里就出现几节：按模型输出的 ## 小节原样落盘，顺序不变
      const sec = splitSections(parts.summary);
      if (sec.order.length) {
        for (const name of sec.order) {
          // 概要只在播放器 / 阅读面板显示，不写进正文（它已经进了 savePanelData）
          if (/^概\s*要$/.test(name)) continue;
          const text = String(sec.map[name] || "").trim();
          if (!text) continue;   // 没内容的小节整节省略（模板提示词里也是这个约定）
          body.push(`## ${name}`, "", text, "");
        }
      } else {
        // 模型没按 ## 分节：整段当作正文摘要，别丢内容
        body.push(String(parts.summary).trim(), "");
      }
    }
    // 文章原文不再写进笔记（右侧阅读视图里能看全文）；只有分析没生成时给一句指路
    if (parts.article && !parts.summary) {
      body.push("> 原文见右侧阅读视图（点笔记里的 source 打开）。这篇没有生成分析，检查「模型 API」后重新生成。", "");
    }
    // 「概要」与「时间戳」不再写进笔记：它们在播放器下方面板显示
    if (!parts.summary && !(parts.transcript || []).length && !articleBody && !(parts.frames || []).length) {
      body.push("> [!warning] 没拿到正文：平台字幕没有，本地转录未成功，也没配模型。", "");
      if (this.settings.lastAsrError) {
        body.push(`> 本地转录报错：\`${String(this.settings.lastAsrError).slice(0, 200)}\``, "");
      }
    }
    // 画面笔记：每页截图 + 时间戳（点了在播放器里跳回那一页）
    const frames = (parts && parts.frames) || [];
    if (frames.length) {
      body.push("## 画面", "");
      for (const f of frames) {
        if (f.img) body.push(`![[${f.img}]]`);
        const link2 = tsLink(link, f.t, "inapp");
        body.push(`- [${fmtTime(f.t)}](${link2}) ${String(f.brief || "").trim().slice(0, 180)}`);
      }
      body.push("");
    }
    return fm.join("\n") + body.join("\n");
  }

  /* ---------- Canvas ---------- */
  async makeCanvas(title, markdown, folder) {
    const source = String(markdown || "");
    const keySection = source.match(/##\s*(?:要点|核心论点|可执行启发)\s*\n([\s\S]*?)(?=\n##\s|$)/);
    const summarySection = source.match(/##\s*概要\s*\n([\s\S]*?)(?=\n##\s|$)/);
    const bulletSource = keySection ? keySection[1] : source;
    const clean = (text) => String(text)
      .replace(/^[-*]\s+/, "")
      .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
      .replace(/[*_`>#]/g, "")
      .trim();
    const bullets = bulletSource.split(/\r?\n/)
      .filter((l) => /^[-*]\s+/.test(l))
      .map(clean)
      .filter((t) => t && !/^打开 Canvas/.test(t))
      .slice(0, 16);
    if (!bullets.length) {
      const fallback = clean(source.replace(/^---[\s\S]*?---/, "")).slice(0, 600);
      if (fallback) bullets.push(fallback);
    }
    const summary = summarySection ? clean(summarySection[1]).slice(0, 700) : "";
    const nid = () => `n${Math.random().toString(36).slice(2, 10)}`;
    const nodes = [];
    const edges = [];
    const nodeHeight = (text) => Math.min(420, Math.max(108, Math.ceil(String(text).length / 22) * 20 + 48));
    const rootId = nid();
    const rootText = `# ${title}${summary ? `\n\n${summary}` : ""}`;
    nodes.push({ id: rootId, type: "text", text: rootText, x: 0, y: 0, width: 320, height: nodeHeight(rootText), color: "4" });
    let previous = nodes[0];
    let y = previous.y + previous.height + 48;
    for (const text of bullets) {
      const id = nid();
      const node = { id, type: "text", text: text.slice(0, 700), x: 0, y, width: 320, height: nodeHeight(text), color: "1" };
      nodes.push(node);
      edges.push({ id: nid(), fromNode: previous.id, toNode: id, fromSide: "bottom", toSide: "top" });
      previous = node;
      y += node.height + 32;
    }
    await ensureFolder(this.app, folder);
    const path = uniquePath(this.app, folder, `${slug(title)}-拆解`).replace(/\.md$/, ".canvas");
    await this.app.vault.create(path, JSON.stringify({ nodes, edges }, null, 2));
    new Notice(`已生成 Canvas：${path}`, 6000);
    return path;
  }

  async linkCanvasInNote(file, canvasPath) {
    if (!file || !canvasPath) return;
    const link = `[[${canvasPath}|打开 Canvas 白板]]`;
    await this.app.vault.process(file, (data) => {
      if (data.includes(canvasPath)) return data;
      const block = `> [!abstract] Canvas 拆解\n> ${link}`;
      const fmEnd = data.indexOf("\n---", 4);
      if (data.startsWith("---") && fmEnd > 0) {
        const at = fmEnd + 4;
        return data.slice(0, at) + `\n${block}\n` + data.slice(at);
      }
      return `${block}\n\n${data.trimStart()}`;
    });
  }

  async canvasFromActiveNote() {
    const { file, text } = await this.noteText();
    const canvasPath = await this.makeCanvas(file.basename, text, this.settings.canvasFolder);
    await this.linkCanvasInNote(file, canvasPath);
  }

  /* ---------- 拆书 ---------- */
  async distillBookPrompt() {
    new FilePickModal(this.app, BOOK_EXT, (f) => this.distillBook(f).catch((e) => this.fail(e)), "选一本书（md / txt / epub）").open();
  }

  async distillBook(file) {
    if (!this.hasLlm()) throw new Error("拆书需要模型 API Key 或开启 magpie 路由");
    new Notice(`读取《${file.basename}》…`);
    let chapters = [];
    if ((file.extension || "").toLowerCase() === "epub") {
      const buf = await this.app.vault.readBinary(file);
      chapters = parseEpub(buf).map((c) => ({ name: `${file.basename} · ${c.name}`, text: c.text }));
    } else {
      const text = await this.app.vault.read(file);
      chapters = splitChapters(text);
      if (!chapters.length) chapters = [{ name: file.basename, text }];
    }
    if (!chapters.length) throw new Error("没能切出章节");
    const outDir = `${this.settings.bookFolder}/${slug(file.basename)}`;
    await ensureFolder(this.app, outDir);
    const index = [`# 《${file.basename}》拆解`, "", `- 章节数：${chapters.length}`, `- 生成时间：${new Date().toLocaleString()}`, "", "## 章节", ""];
    let n = 0;
    for (const ch of chapters) {
      n += 1;
      new Notice(`拆解 ${n}/${chapters.length}…`, 1500);
      let md = "";
      try {
        md = await chat(this.settings, [
          { role: "system", content: "你是精读助手。只依据给定原文，不编造，输出 Markdown，始终使用简体中文，不要使用繁体字。" },
          { role: "user", content: `原文（章节：${ch.name}）：\n${ch.text.slice(0, 14000)}\n\n请输出：\n## 一句话总结\n## 核心论点\n（3-5 条，每条附原文关键句）\n## 概念与人物\n## 可执行启发\n（2-4 条）` },
        ], { maxTokens: 2500, tag: "拆书" });
      } catch (e) {
        md = `> 本章摘要生成失败：${e.message}`;
      }
      const head = `---\ntitle: ${fmValue(ch.name)}\nbook: ${fmValue(file.basename)}\nchapter: ${n}\ncreated: ${new Date().toISOString().slice(0, 10)}\ntags:\n  - book-notes\n---\n\n`;
      const path = uniquePath(this.app, outDir, `${pad2(n)} ${slug(ch.name)}`);
      await this.app.vault.create(path, head + md + "\n");
      index.push(`- [[${path.replace(/\.md$/, "")}|${headingOf(ch.name)}]]`);
    }
    await this.app.vault.create(uniquePath(this.app, outDir, "00 索引"), index.join("\n") + "\n");
    new Notice(`拆书完成：${outDir}`, 8000);
    this.recordHabit("distill-book");
  }

  /* ---------- OCR ---------- */
  async ocrPrompt() {
    new FilePickModal(this.app, ["png", "jpg", "jpeg", "webp", "gif", "bmp"], (f) => this.ocrImage(f).catch((e) => this.fail(e)), "选一张图片").open();
  }

  /**
   * 本地 OCR 一张图（传 base64）：写临时文件 → rapidocr → 返回换行拼接的文本。
   * 本机没装 OCR 或读不出字时返回 ""，调用方自己决定要不要退回视觉模型。
   */
  async ocrDataUrlLocal(b64) {
    if (!b64 || !nodeFs || !nodePath || !nodeOs) return "";
    if (this.settings.localOcr === false) return "";
    if (!(await this.localOcrReady())) return "";
    const dir = nodePath.join(nodeOs.tmpdir(), `vns-ocr-${Date.now()}`);
    const png = nodePath.join(dir, "img.png");
    try {
      nodeFs.mkdirSync(dir, { recursive: true });
      nodeFs.writeFileSync(png, Buffer.from(String(b64), "base64"));
      const rows = await this.runOcrBatch([png], null);
      return rows.map((r) => r[1]).join("\n").trim();
    } catch (e) {
      console.debug("[vns] 本地 OCR 失败", (e && e.message) || e);
      return "";
    } finally {
      try { nodeFs.rmSync(dir, { recursive: true, force: true }); } catch (e) { /* ignore */ }
    }
  }

  async ocrImage(file) {
    const buf = await this.app.vault.readBinary(file);
    const b64 = Buffer.from(buf).toString("base64");
    // 先试本地 OCR（0 token）；读不出字再走视觉模型
    let md = await this.ocrDataUrlLocal(b64);
    if (!md) {
      const vHint = this.visionModelHint();
      if (vHint) throw new Error(`${vHint}（本机本地 OCR 也没读出来，可以先在设置里装本地字幕 OCR）`);
      const ext = (file.extension || "png").toLowerCase().replace("jpg", "jpeg");
      md = await chat(this.settings, [{
        role: "user",
        content: [
          { type: "text", text: "把图片里的文字完整提取出来，保留标题层级和列表结构；如果有表格用 Markdown 表格。只输出内容，不要解释。" },
          { type: "image_url", image_url: { url: `data:image/${ext};base64,${b64}` } },
        ],
      }], { model: this.settings.visionModel, maxTokens: 3000, tag: "图片 OCR" });
    }

    await ensureFolder(this.app, this.settings.ocrFolder);
    const head = `---\ntitle: ${fmValue(file.basename)}\nsource: ${fmValue(file.path)}\ntype: ocr\ncreated: ${new Date().toISOString().slice(0, 10)}\ntags:\n  - ocr\n---\n\n![[${file.name}]]\n\n`;
    const path = uniquePath(this.app, this.settings.ocrFolder, `${slug(file.basename)}-OCR`);
    await this.app.vault.create(path, head + md + "\n");
    new Notice(`OCR 完成：${path}`, 6000);
  }

  /* ---------- Web Clipper 兼容 ---------- */
  /** 播放进度的键：优先用归一化后的视频地址，本地文件用路径 */
  progressKey(link) {
    if (!link) return "";
    if (link.url) return canonicalUrl(link.url);
    if (link.path) return String(link.path).toLowerCase();
    return String(link.id || "");
  }

  /** 播放位置单独存一个文件：它每 5 秒就要更新一次，写进 settings 会把整个 data.json 反复重写 */
  progressFilePath() { return ".vns/play-progress.json"; }

  /** 懒加载播放位置（含老版本存在 settings.playProgress 里的数据迁移） */
  async ensureProgressLoaded() {
    if (this._progress) return this._progress;
    this._progress = {};
    try {
      const adapter = this.app.vault.adapter;
      const path = this.progressFilePath();
      if (await adapter.exists(path)) {
        const raw = JSON.parse(await adapter.read(path));
        if (raw && typeof raw === "object") this._progress = raw;
      }
    } catch (e) { console.debug("[vns] 播放位置读取失败", e && e.message); }
    const legacy = this.settings.playProgress;
    if (legacy && Object.keys(legacy).length) {
      for (const k of Object.keys(legacy)) if (!this._progress[k]) this._progress[k] = legacy[k];
      this.settings.playProgress = {};
      this.saveSettings().catch(() => {});
    }
    return this._progress;
  }

  /** 落盘（5 秒内的多次更新合并成一次写） */
  async flushProgress() {
    if (this._progressTimer) { clearTimeout(this._progressTimer); this._progressTimer = 0; }
    try {
      const adapter = this.app.vault.adapter;
      const dir = ".vns";
      if (!(await adapter.exists(dir))) await adapter.mkdir(dir);
      await adapter.write(this.progressFilePath(), JSON.stringify(this._progress || {}));
    } catch (e) { console.debug("[vns] 播放位置保存失败", e && e.message); }
  }

  readProgress(link) {
    const key = this.progressKey(link);
    if (!key) return null;
    const all = this._progress || this.settings.playProgress || {};
    return all[key] || null;
  }

  /** 记住播放位置；超过 300 条就按时间淘汰最旧的 */
  async saveProgress(link, t, d) {
    const key = this.progressKey(link);
    if (!key || !isFinite(t)) return;
    await this.ensureProgressLoaded();
    const all = this._progress;
    all[key] = { t: Math.floor(t), d: isFinite(d) ? Math.floor(d) : 0, at: Date.now() };
    const keys = Object.keys(all);
    if (keys.length > 300) {
      keys.sort((a, b) => (all[a].at || 0) - (all[b].at || 0));
      for (const k of keys.slice(0, keys.length - 300)) delete all[k];
    }
    clearTimeout(this._progressTimer);
    this._progressTimer = setTimeout(() => { this.flushProgress().catch(() => {}); }, 5000);
  }

  /** 索引查询：写和读都先归一化，同一视频的 ?t= / 尾斜杠不会变成两条 */
  lookupNote(url) {
    if (!url) return undefined;
    return this.noteIndex.get(canonicalUrl(url)) || this.noteIndex.get(String(url));
  }

  /** 索引写入（唯一入口，保证键已归一化） */
  rememberNote(url, path) {
    if (!url) return;
    this.noteIndex.set(canonicalUrl(url), path);
  }

  /**
   * 重建索引：走 metadataCache，不读文件正文。
   * 旧实现对所有 md 做 cachedRead 只为取 frontmatter 的 source，几千篇笔记要等好几秒。
   */
  async rebuildIndex() {
    this.noteIndex.clear();
    const files = this.app.vault.getMarkdownFiles();
    for (const f of files) {
      const fm = this.app.metadataCache.getFileCache(f)?.frontmatter;
      const url = fm && (fm.source || fm.url || fm.video);
      if (!url) continue;
      const key = canonicalUrl(String(url));
      if (!key) continue;
      if (/bilibili\.com|youtube\.com|youtu\.be|douyin\.com|iesdouyin\.com/.test(key)) this.noteIndex.set(key, f.path);
    }
    // metadataCache 还没就绪时（首次启动）过几秒补建一次，避免索引为空
    if (!this.noteIndex.size && files.length && !this._indexRetried) {
      this._indexRetried = true;
      setTimeout(() => { try { this.rebuildIndex(); } catch (e) { /* ignore */ } }, 4000);
    }
    console.debug(`[vns] 索引到 ${this.noteIndex.size} 篇视频笔记`);
  }

  /** 文件改名：把索引里指向旧路径的键改到新路径；内容变化则重新登记 */
  reindexFile(file, oldPath) {
    if (!file || file.extension !== "md") return;
    if (oldPath) {
      for (const [k, v] of this.noteIndex) if (v === oldPath) this.noteIndex.set(k, file.path);
    }
    const fm = this.app.metadataCache.getFileCache(file)?.frontmatter;
    const url = fm && (fm.source || fm.url || fm.video);
    if (url) this.rememberNote(String(url), file.path);
  }

  async enrichClippings() {
    const folder = this.settings.inboxFolder;
    const files = this.app.vault.getMarkdownFiles().filter((f) => f.path.startsWith(`${folder}/`));
    let done = 0;
    for (const f of files) {
      if (done >= 15) break;
      const text = await this.app.vault.cachedRead(f);
      if (!/^source:/m.test(text)) continue;
      if (/^## 时间戳/m.test(text)) continue;
      const m = text.match(/^source:\s*"?([^"\n]+)"?/m);
      if (!m) continue;
      const link = detectLink(m[1]);
      if (!["bilibili", "youtube", "douyin"].includes(link.kind)) continue;
      link.url = m[1].trim();
      new Notice(`补全 ${f.basename}…`, 1500);
      const transcript = await this.fetchTranscript(link);
      if (!transcript.length) continue;
      const section = ["", "## 时间戳", "", ...transcript.map(([t, s]) => `- [${fmtTime(t)}](${tsLink(link, t, "inapp")}) ${s}`), ""].join("\n");
      await this.app.vault.process(f, (d) => `${d.trimEnd()}\n${section}`);
      done += 1;
    }
    new Notice(done ? `已补全 ${done} 篇剪藏` : "没有需要补全的剪藏（或都没有字幕）", 6000);
  }

  /* ---------- 使用习惯 ---------- */
  recordHabit(kind) {
    if (!this.settings.habitEnabled) return;
    const h = this.settings.habits || { counters: {}, events: [] };
    h.counters[kind] = (h.counters[kind] || 0) + 1;
    h.events = [{ t: new Date().toISOString(), kind }].concat(h.events || []).slice(0, 200);
    this.settings.habits = h;
    clearTimeout(this._habitTimer);
    this._habitTimer = setTimeout(() => this.saveSettings().catch(() => {}), 2000);
  }

  /** 生成使用习惯分析文本（统计 + 可选的模型分析），不落盘；writeHabitNote 与反馈邮件共用 */
  async buildHabitMd() {
    const h = this.settings.habits || { counters: {}, events: [] };
    const rows = Object.entries(h.counters || {}).sort((a, b) => b[1] - a[1]);
    const events = Array.isArray(h.events) ? h.events.slice(0, 60) : [];
    const label = (k) => HABIT_LABELS[k] || k;

    // 原始统计（永远都有，作为 AI 分析的依据 + 没有模型时的兜底）
    const statLines = [
      `## 功能使用频次`,
      "",
      "| 操作 | 次数 |",
      "| --- | --- |",
      ...rows.map(([k, v]) => `| ${label(k)} | ${v} |`),
      "",
      "## 最近操作",
      "",
      ...events.slice(0, 30).map((e) => `- ${String(e.t).replace("T", " ").slice(0, 16)} · ${label(e.kind)}`),
    ];

    let analysis = "";
    if (this.hasLlm() && rows.length) {
      try {
        new Notice("正在让模型分析使用习惯…", 4000);
        const prompt = [
          "下面是我（用户）用一款 Obsidian 视频笔记插件的操作统计。请像产品负责人一样分析，输出 Markdown，不要客套，不要重复表格。",
          "",
          "统计（操作 → 次数，从高到低）：",
          rows.slice(0, 40).map(([k, v]) => `- ${label(k)}: ${v}`).join("\n"),
          "",
          "最近 40 次操作时间线（时间 · 操作）：",
          events.slice(0, 40).map((e) => `- ${String(e.t).replace("T", " ").slice(0, 16)} · ${label(e.kind)}`).join("\n"),
          "",
          "请按这四节输出，每节 3-5 条，短句、具体：",
          "1. 使用画像：我主要把它当成什么工具，哪些链路已经跑顺了（用数据说话）。",
          "2. 高频路径：我实际的典型工作流（按顺序串起来），指出其中可能多余的步骤。",
          "3. 摩擦点推测：哪些功能我几乎没用（次数为 0 或 1），可能是入口太深、不知道有、或不需要。",
          "4. 改进建议：按「省时间」排序，给出 3 条可执行建议（含应该调整的设置项）。",
        ].join("\n");
        const reply = await chat(this.settings, [{ role: "user", content: prompt }], { maxTokens: 6000, temperature: 0.4, tag: "习惯分析" });
        if (reply && reply.trim().length > 40) analysis = reply.trim();
      } catch (e) {
        analysis = `> 模型分析失败：${(e && e.message) || e}（下面是统计结果）`;
      }
    }

    const lines = [
      `# 使用习惯分析`,
      "",
      `> 由 Video Note Studio 生成于 ${new Date().toLocaleString()}｜统计自 ${rows.reduce((a, r) => a + r[1], 0)} 次操作`,
      "",
      "## 模型分析",
      "",
      analysis || "> 还没有配置模型（设置 → 模型 API，或开 magpie 路由），所以只有下面的原始统计。配好后重新运行本命令即可得到分析。",
      "",
      ...statLines,
      "",
      "## 给后续开发的提示",
      "",
      ...(rows.length
        ? [`- 用得最多的是 \`${label(rows[0][0])}\`（${rows[0][1]} 次），优先打磨这条路径。`,
           `- 冷门操作：${rows.filter((r) => r[1] <= 1).map((r) => `\`${label(r[0])}\``).join("、") || "暂无"}，考虑合并或下线。`]
        : ["- 还没有统计数据，用几次功能后再生成。"]),
      "",
    ];
    const target = normalizePath(this.settings.habitNote || "使用习惯.md");
    return { text: lines.join("\n"), target, analysis, rows };
  }

  async writeHabitNote() {
    const { text, target } = await this.buildHabitMd();
    await ensureFolder(this.app, target.split("/").slice(0, -1).join("/") || ".");
    const existing = this.app.vault.getAbstractFileByPath(target);
    if (existing) await this.app.vault.modify(existing, text);
    else await this.app.vault.create(target, text);
    new Notice(`已生成使用习惯分析：${target}`, 6000);
  }

  /** 反馈邮件（附使用习惯分析）：正文带一段按操作统计 + 模型分析提炼的建议；mailto 协议带不了附件，md 文件落盘后在资源管理器里定位，拖进邮件即可（md 全文同时复制进剪贴板兜底） */
  async sendFeedbackWithHabits(mail) {
    const h = this.settings.habits || { counters: {} };
    const total = Object.values(h.counters || {}).reduce((a, v) => a + v, 0);
    if (!total) {
      new Notice("使用习惯统计还是空的：先用几次功能，再来生成附分析的反馈邮件", 8000);
      return;
    }
    this.recordHabit("habit-feedback");
    const { text, target, analysis, rows } = await this.buildHabitMd();
    await ensureFolder(this.app, target.split("/").slice(0, -1).join("/") || ".");
    const existing = this.app.vault.getAbstractFileByPath(target);
    if (existing) await this.app.vault.modify(existing, text);
    else await this.app.vault.create(target, text);

    // 从模型分析里抠「改进建议」一段作为邮件正文；没有模型分析时退回用高频统计概括
    let advice = "";
    const ls = String(analysis || "").split("\n");
    const i = ls.findIndex((l) => l.includes("改进建议"));
    if (i >= 0) {
      const head = ls[i].trim().replace(/^#{1,6}\s*/, "").replace(/^(\d+[.、)]\s*)?改进建议[：:]?\s*/, "");
      const out = head ? [head] : [];
      for (let j = i + 1; j < ls.length && out.length < 8; j++) {
        const l = ls[j].trim();
        if (/^(?:\d+[.、)]\s*|#{1,6}\s|\*\*\d)/.test(l) && out.length) break;
        if (l) out.push(l.replace(/^- /, "· "));
        else if (out.length) break;
      }
      advice = out.join("\n");
    }
    const label = (k) => HABIT_LABELS[k] || k;
    const top = rows.slice(0, 5).map(([k, v]) => `${label(k)} ${v} 次`).join("、");
    const body = [
      "你好，这是我在使用 Video Note Studio 时的一点反馈。",
      "",
      "【使用建议】（按我的操作统计 + 模型分析提炼）",
      advice || `- 最常用的功能：${top}`,
      "",
      `【简要统计】共 ${total} 次操作，最高频：${top}`,
      "",
      `完整分析已存为库内文件：${target}（全文已在剪贴板，邮件里请附上该文件）`,
      "",
      "—— 由 Video Note Studio「写邮件（附使用习惯分析）」生成",
    ].join("\n");
    try {
      window.open(`mailto:${mail}?subject=${encodeURIComponent("Video Note Studio 使用反馈（附使用习惯分析）")}&body=${encodeURIComponent(body)}`);
    } catch (e) {
      new Notice(`系统没有默认邮件客户端。收件邮箱：${mail}`, 8000);
    }
    try {
      const electron = require("electron");
      const abs = nodePath.join(this.app.vault.adapter.getBasePath(), target);
      if (typeof electron.shell.showItemInFolder === "function") electron.shell.showItemInFolder(abs);
      else await electron.shell.openPath(abs);
      await copyTextToClipboard(text);
      new Notice(`分析已生成：${target}（全文已复制到剪贴板，请在邮件里拖入该文件作附件）`, 9000);
    } catch (e) {
      new Notice(`已生成 ${target}，请到库里找到它拖进邮件附件`, 8000);
    }
  }
}

function headingOf(name) { return String(name).replace(/[#\[\]|]/g, "").slice(0, 60); }

module.exports = VideoNoteStudio;