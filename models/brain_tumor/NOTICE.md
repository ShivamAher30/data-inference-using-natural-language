# Brain MRI segmentation model

Yara Elshehawi published the trained U-Net for research and educational use. The model card identifies the license as Apache 2.0. This directory includes the license and an ONNX conversion of the inference graph and learned weights. [Original model and model card](https://huggingface.co/yaraa11/brain-tumor-segmentation/tree/6f6440c11c9ce348a5333d7e26201b6bbb26b672) · [Apache 2.0](LICENSE.txt)

The conversion transposes convolution weights to channels-first, retains nearest-neighbor upsampling and omits optimizer state. The input is one 224 × 224 grayscale slice scaled to [0, 1]. The binary mask uses a threshold of 0.5. ONNX Runtime executes on the local CPU. The application resizes the mask to the original display dimensions before drawing the contour and locator rings.

Original Keras artifact SHA-256 `95c702382be2ddb4bcd0d884502bcd14a1023815801e0bcfe8370b58426ebb88`.

Converted ONNX artifact SHA-256 `7eaec75a8e471c6dedd4ea6442d3b45c7370b276cba301739de6d25c114b67de`.
